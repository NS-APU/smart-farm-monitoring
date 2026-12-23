import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { jsonResponse } from '../../support/frontend.ts';
import {
  READ_ONLY_LOGIN,
  callsOf,
  errorBody,
  loginWith,
  renderApp,
  type Routes,
  at,
} from '../../support/management-frontend.ts';

const EQUIPMENT_CONNECTION = {
  type: 'HTTP',
  protocol: 'HTTPS',
  host: 'fileserver.example.ac.jp',
  port: 8443,
  authMethod: 'BASIC',
  apiKeyHeaderName: 'X-API-Key',
};

function source(overrides: Record<string, unknown> = {}) {
  return {
    sourceId: 'robot',
    kind: 'ROBOT',
    profileId: 'robot-v1',
    formatProfile: { versionLabel: 'v0.1', status: 'PROVISIONAL' },
    lastStartedAt: '2026-10-09T02:00:00.000Z',
    lastSuccessAt: '2026-10-09T01:00:00.000Z',
    equipment: [
      {
        equipmentId: 'ROBOT-1',
        name: '収穫ロボット1',
        sourceFilePath: '/data/robot-1.json',
        connection: EQUIPMENT_CONNECTION,
        credentials: { state: 'CONFIGURED', updatedAt: '2026-10-09T03:00:00.000Z' },
        autoIngestEnabled: true,
        lastStartedAt: '2026-10-09T02:00:00.000Z',
        lastResult: 'FAILURE',
        lastSuccessAt: '2026-10-09T01:00:00.000Z',
        lastDataAt: '2026-10-09T00:30:00.000Z',
      },
      {
        equipmentId: 'ROBOT-2',
        name: '収穫ロボット2',
        autoIngestEnabled: true,
        lastStartedAt: null,
        lastResult: null,
        lastSuccessAt: null,
        lastDataAt: null,
      },
    ],
    isRunning: false,
    ...overrides,
  };
}

const SETTINGS = {
  sources: [
    source(),
    source({
      sourceId: 'environment-sensor',
      kind: 'SENSOR',
      lastStartedAt: null,
      lastSuccessAt: null,
      equipment: [
        {
          equipmentId: 'SENSOR-1',
          name: '環境センサー1',
          autoIngestEnabled: false,
          lastStartedAt: null,
          lastResult: null,
          lastSuccessAt: null,
          lastDataAt: null,
        },
      ],
      formatProfile: { versionLabel: 'v1.0', status: 'CONFIRMED' },
    }),
    source({ sourceId: 'custom-source', isRunning: true, equipment: [] }),
  ],
};

function ingestionLog(overrides: Record<string, unknown> = {}) {
  return {
    logId: 'l-1',
    sourceId: 'robot',
    equipmentId: 'ROBOT-1',
    startedAt: '2026-10-09T02:00:00.000Z',
    finishedAt: '2026-10-09T02:00:05.000Z',
    result: 'SUCCESS',
    filesProcessed: 2,
    recordCount: 10,
    rejectedCount: 1,
    attempts: 1,
    ...overrides,
  };
}

const QUEUE = { PENDING: 1, SENT: 2, FAILED: 3, HELD: 4, EXPIRED: 5 };

function federationLog(overrides: Record<string, unknown> = {}) {
  return {
    logId: 'f-1',
    occurredAt: '2026-10-09T02:00:00.000Z',
    result: 'SENT',
    itemCount: 5,
    ...overrides,
  };
}

function baseRoutes(extra: Routes = {}): Routes {
  return {
    'GET /ingestion/settings': () => jsonResponse(SETTINGS),
    'GET /ingestion/logs': () =>
      jsonResponse({
        items: [
          ingestionLog(),
          ingestionLog({
            logId: 'l-2',
            result: 'FAILURE',
            errorMessage: '接続できませんでした',
            sourceId: 'unknown-src',
            // 設備に結びつかないログ（取り込み元単位）
            equipmentId: undefined,
            deletedEquipmentCount: 2,
          }),
        ],
        nextCursor: null,
      }),
    'GET /federation/logs': () =>
      jsonResponse({
        items: [
          federationLog(),
          federationLog({ logId: 'f-2', result: 'HELD', message: '連携先が停止中です' }),
        ],
        nextCursor: null,
        queue: QUEUE,
      }),
    ...extra,
  };
}

beforeEach(() => {
  window.history.pushState(null, '', '/');
});

function buttonOf(scope: HTMLElement, name: string): HTMLButtonElement {
  return within(scope).getByRole<HTMLButtonElement>('button', { name });
}

function card(sourceId: string): HTMLElement {
  return screen.getByTestId(`source-${sourceId}`);
}

/** 取り込み状況・取り込みのログ・農業情報基盤連携は、別々の画面（メニューの項目）。 */
const STATUS_PATH = '/settings/ingestion';
const LOGS_PATH = '/settings/ingestion/logs';
const FEDERATION_PATH = '/settings/ingestion/federation';

describe('取り込み（UC-15・UC-16。SC-11）', () => {
  it('取り込み元は、タブで切り替える（ロボット・環境センサー）。選んだ取り込み元のカードだけを示す。解釈に使っている仕様・取り込み元の最終の実行は示さない。共通の接続の入力と、取り込み元ごとの有効の設定（チェックボックス・設定を保存）と、最終の成功は、ない', async () => {
    renderApp('/settings/ingestion', baseRoutes());

    const robot = await screen.findByTestId('source-robot');
    expect(within(robot).getByRole('heading', { name: 'ロボットデータ' })).toBeDefined();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'ロボットデータ',
      '環境センサーデータ',
      'custom-source',
    ]);
    // 既定は、ロボット。ほかの取り込み元のカードは、示さない
    expect(screen.getByRole('tab', { name: 'ロボットデータ' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(screen.queryByTestId('source-environment-sensor')).toBeNull();
    expect(screen.getByRole('tabpanel')).toBeDefined();
    // 解釈に使っている仕様・取り込み元の最終の実行は、示さない
    expect(robot.textContent).not.toContain('解釈に使っている仕様');
    expect(robot.textContent).not.toContain('v0.1');
    expect(screen.queryByTestId('last-started-robot')).toBeNull();
    expect(robot.textContent).not.toContain('最終の成功');
    // 取り込み元の共通の接続の入力は、ない（接続は、設備ごとに、設備のダイアログで設定する）
    expect(within(robot).queryByLabelText('接続先', { exact: false })).toBeNull();
    expect(within(robot).queryByLabelText('ホスト', { exact: false })).toBeNull();
    expect(within(robot).queryByLabelText('認証方式', { exact: false })).toBeNull();
    expect(within(robot).queryByRole('button', { name: '認証情報を保存' })).toBeNull();
    // 取得間隔・自動取り込みの有効／無効は、設備ごとの設定（接続設定）。この画面には、入力欄を出さず、案内を示す
    expect(within(robot).queryByLabelText('取得間隔', { exact: false })).toBeNull();
    expect(screen.getByTestId('interval-moved-robot').textContent).toBe(
      'ファイルパス・取得間隔・自動取り込みの有効／無効は、設備ごとの「接続設定」で設定します。',
    );
    expect(within(robot).queryByRole('checkbox')).toBeNull();
    expect(within(robot).queryByRole('button', { name: '設定を保存' })).toBeNull();
    expect(within(robot).queryByTestId('enabled-impact-robot')).toBeNull();
  });

  it('タブを選ぶと、その取り込み元のカードに替わり、URL のクエリ source に残す', async () => {
    renderApp('/settings/ingestion', baseRoutes());
    await screen.findByTestId('source-robot');

    fireEvent.click(screen.getByRole('tab', { name: '環境センサーデータ' }));

    const sensor = await screen.findByTestId('source-environment-sensor');
    expect(screen.queryByTestId('source-robot')).toBeNull();
    expect(within(sensor).getByRole('heading', { name: '環境センサーデータ' })).toBeDefined();
    expect(
      screen.getByRole('tab', { name: '環境センサーデータ' }).getAttribute('aria-selected'),
    ).toBe('true');
    expect(window.location.search).toBe('?source=environment-sensor');
  });

  it('URL に source があれば、そのタブを選んで開く。未知の取り込み元（custom-source）は、識別子のままで、実行中は、その旨を示し、操作できない。知らない値は、既定のロボット', async () => {
    const view = renderApp('/settings/ingestion?source=custom-source', baseRoutes());

    const custom = await screen.findByTestId('source-custom-source');
    expect(within(custom).getByRole('heading', { name: 'custom-source' })).toBeDefined();
    expect(custom.textContent).toContain('実行中');
    expect(
      within(custom).getByRole<HTMLButtonElement>('button', { name: '取得中…' }).disabled,
    ).toBe(true);
    expect(within(custom).queryByRole('button', { name: '設定を保存' })).toBeNull();
    view.unmount();

    const sensorView = renderApp('/settings/ingestion?source=environment-sensor', baseRoutes());
    expect(await screen.findByTestId('source-environment-sensor')).toBeDefined();
    expect(screen.queryByTestId('source-robot')).toBeNull();
    sensorView.unmount();

    renderApp('/settings/ingestion?source=unknown', baseRoutes());
    expect(await screen.findByTestId('source-robot')).toBeDefined();
  });

  it('タブは、矢印キーで前後に移れる（端は反対側へ。Home・End は先頭・末尾）。選んでいるタブだけが、タブ順に入る', async () => {
    renderApp('/settings/ingestion', baseRoutes());
    await screen.findByTestId('source-robot');
    const robotTab = screen.getByRole('tab', { name: 'ロボットデータ' });
    const sensorTab = screen.getByRole('tab', { name: '環境センサーデータ' });
    expect(robotTab.getAttribute('tabindex')).toBe('0');
    expect(sensorTab.getAttribute('tabindex')).toBe('-1');
    expect(screen.getByRole('tablist', { name: '取り込み元' })).toBeDefined();

    fireEvent.keyDown(robotTab, { key: 'ArrowRight' });
    await screen.findByTestId('source-environment-sensor');
    expect(sensorTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(sensorTab);

    fireEvent.keyDown(sensorTab, { key: 'ArrowLeft' });
    await screen.findByTestId('source-robot');
    fireEvent.keyDown(robotTab, { key: 'ArrowLeft' });
    await screen.findByTestId('source-custom-source');
    const customTab = screen.getByRole('tab', { name: 'custom-source' });
    expect(document.activeElement).toBe(customTab);

    fireEvent.keyDown(customTab, { key: 'Home' });
    await screen.findByTestId('source-robot');
    fireEvent.keyDown(robotTab, { key: 'End' });
    await screen.findByTestId('source-custom-source');
  });

  it('連携の記録の「期限切れ」（破棄の期限を過ぎて破棄した）と、連携キューの期限切れの件数を表示する', async () => {
    renderApp(
      FEDERATION_PATH,
      baseRoutes({
        'GET /federation/logs': () =>
          jsonResponse({
            items: [
              federationLog({
                logId: 'f-3',
                result: 'EXPIRED',
                itemCount: 7,
                message: '連携の期限（30 日）を過ぎた項目を、破棄しました',
              }),
            ],
            nextCursor: null,
            queue: QUEUE,
          }),
      }),
    );

    const [row] = await screen.findAllByTestId('federation-log-row');

    expect(row?.getAttribute('data-result')).toBe('EXPIRED');
    expect(row?.textContent).toContain('期限切れ');
    expect(row?.textContent).toContain('連携の期限（30 日）を過ぎた項目を、破棄しました');
    expect(screen.getByTestId('queue-EXPIRED').textContent).toContain('期限切れ');
    expect(screen.getByTestId('queue-EXPIRED').textContent).toContain('5');
  });

  it('連携の記録の結果が、画面の知らない値でも、応答全体の解析に失敗せず、「不明」と表示する（ほかの行は、そのまま）', async () => {
    renderApp(
      FEDERATION_PATH,
      baseRoutes({
        'GET /federation/logs': () =>
          jsonResponse({
            items: [
              federationLog({ logId: 'f-new', result: 'NEW_RESULT', itemCount: 1 }),
              federationLog({ logId: 'f-ok', result: 'SENT', itemCount: 2 }),
            ],
            nextCursor: null,
            queue: { ...QUEUE, NEW_STATUS: 9 },
          }),
      }),
    );

    const rows = await screen.findAllByTestId('federation-log-row');

    expect(rows[0]?.getAttribute('data-result')).toBe('UNKNOWN');
    expect(rows[0]?.textContent).toContain('不明');
    expect(rows[1]?.textContent).toContain('送信済み');
    // 未知の状態の件数は、キューの集計の対象外（既知の 5 件だけを示す）
    expect(screen.getByTestId('federation-queue').querySelectorAll('li')).toHaveLength(5);
  });

  it('取り込みのログの結果が、画面の知らない値でも、「不明」と表示する。ハウスごとの結果の内訳が未知でも、解析に失敗しない', async () => {
    renderApp(
      LOGS_PATH,
      baseRoutes({
        'GET /ingestion/logs': () =>
          jsonResponse({
            items: [
              ingestionLog({
                logId: 'l-new',
                result: 'NEW_RESULT',
                facilities: [{ facilityId: 'HOUSE-01', result: 'NEW_RESULT', recordCount: 1 }],
              }),
            ],
            nextCursor: null,
          }),
      }),
    );

    const [row] = await screen.findAllByTestId('ingestion-log-row');

    expect(row?.getAttribute('data-result')).toBe('UNKNOWN');
    expect(row?.textContent).toContain('不明');
  });

  it('設備ごとの最終の実行結果が、画面の知らない値でも、「不明」と表示する', async () => {
    renderApp(
      '/settings/ingestion',
      settingsRoutes([equipmentStatus({ lastResult: 'NEW_RESULT', lastStartedAt: minutesAgo(1) })]),
    );

    expect((await screen.findByTestId('equipment-result-ROBOT-01')).textContent).toBe('不明');
  });

  it('即時取得の結果が、画面の知らない値でも、「不明」と示す（成功の表示にはしない）', async () => {
    renderApp(
      '/settings/ingestion',
      baseRoutes({
        'POST /ingestion/robot/run': () =>
          jsonResponse({
            sourceId: 'robot',
            result: 'NEW_RESULT',
            filesProcessed: 2,
            recordCount: 10,
            rejectedCount: 3,
            attempts: 1,
          }),
      }),
    );
    const robot = await screen.findByTestId('source-robot');

    fireEvent.click(within(robot).getByRole('button', { name: 'すべての設備を即時取得' }));

    const message = await screen.findByTestId('result-robot');
    expect(message.textContent).toContain('（不明）');
    expect(message.className).toContain('form-error');
  });

  it('取り込みのログ（日時・取り込み元・結果・件数・エラー内容）を表示する', async () => {
    renderApp(LOGS_PATH, baseRoutes());

    const logRows = await screen.findAllByTestId('ingestion-log-row');
    expect(logRows[0]?.getAttribute('data-result')).toBe('SUCCESS');
    expect(logRows[0]?.textContent).toContain('ロボットデータ');
    // 設備の名前（設備に結びつかないログは、「—」）
    expect(logRows[0]?.querySelectorAll('td')[2]?.textContent).toBe('収穫ロボット1');
    expect(logRows[0]?.querySelectorAll('td')[7]?.textContent).toBe('—');
    expect(logRows[0]?.querySelectorAll('td')[8]?.textContent).toBe('—');
    expect(logRows[1]?.querySelectorAll('td')[2]?.textContent).toBe('—');
    // 削除済みの設備のレコードの数（取り込み元単位のログにある場合）
    expect(logRows[1]?.querySelectorAll('td')[7]?.textContent).toBe('2');
    expect(logRows[1]?.textContent).toContain('unknown-src');
    expect(logRows[1]?.textContent).toContain('接続できませんでした');
  });

  it('連携の状況（キューの件数・結果の記録）を表示する', async () => {
    renderApp(FEDERATION_PATH, baseRoutes());

    const federationRows = await screen.findAllByTestId('federation-log-row');
    expect(federationRows).toHaveLength(2);
    expect(federationRows[0]?.textContent).toContain('送信済み');
    expect(federationRows[0]?.textContent).not.toContain('成功');
    expect(federationRows[0]?.querySelectorAll('td')[3]?.textContent).toBe('—');
    expect(federationRows[1]?.textContent).toContain('保留');
    expect(federationRows[1]?.textContent).toContain('連携先が停止中です');
    expect(screen.getByTestId('queue-PENDING').textContent).toContain('1');
    expect(screen.getByTestId('queue-HELD').textContent).toContain('4');
  });

  describe('失敗の行の設備とファイルのパス（SC-11-6 の残り）', () => {
    function failureRoutes(items: Record<string, unknown>[]): Routes {
      return baseRoutes({
        'GET /ingestion/logs': () => jsonResponse({ items, nextCursor: null }),
      });
    }

    const equipmentCellOf = (row: HTMLElement | undefined) => row?.querySelectorAll('td')[2];

    it('失敗の行に、設備名と、その設備のファイルのパスを示す（接続先のホスト名・認証情報は示さない）', async () => {
      renderApp(
        LOGS_PATH,
        failureRoutes([
          ingestionLog({
            logId: 'l-f',
            result: 'FAILURE',
            errorMessage: '1件のファイルを取り込めませんでした',
          }),
        ]),
      );

      const row = at(await screen.findAllByTestId('ingestion-log-row'), 0);

      const path = await within(row).findByTestId('ingestion-log-path');
      expect(path.textContent).toBe('ファイルのパス（現在の設定）: /data/robot-1.json');
      expect(equipmentCellOf(row)?.textContent).toContain('収穫ロボット1');
      expect(row.textContent).not.toContain('fileserver.example.ac.jp');
      expect(row.textContent).not.toContain('8443');
    });

    it('成功・一部成功の行には、ファイルのパスを示さない（設備名だけ）', async () => {
      renderApp(
        LOGS_PATH,
        failureRoutes([
          ingestionLog({ logId: 'l-s' }),
          ingestionLog({ logId: 'l-p', result: 'PARTIAL' }),
        ]),
      );

      const rows = await screen.findAllByTestId('ingestion-log-row');

      await waitFor(() => {
        expect(equipmentCellOf(rows[0])?.textContent).toBe('収穫ロボット1');
      });
      expect(equipmentCellOf(rows[1])?.textContent).toBe('収穫ロボット1');
      expect(screen.queryByTestId('ingestion-log-path')).toBeNull();
    });

    it('設備にファイルのパスがなければ、その旨を示す', async () => {
      renderApp(
        LOGS_PATH,
        failureRoutes([ingestionLog({ logId: 'l-n', equipmentId: 'ROBOT-2', result: 'FAILURE' })]),
      );

      const row = at(await screen.findAllByTestId('ingestion-log-row'), 0);

      const path = await within(row).findByTestId('ingestion-log-path');
      expect(path.textContent).toBe('ファイルのパスは未設定です');
      expect(equipmentCellOf(row)?.textContent).toContain('収穫ロボット2');
    });

    it('削除済みの設備の失敗は、「（削除済みの設備）」と示し、識別子・ファイルのパスは示さない', async () => {
      renderApp(
        LOGS_PATH,
        failureRoutes([ingestionLog({ logId: 'l-d', equipmentId: 'ROBOT-9', result: 'FAILURE' })]),
      );

      const row = at(await screen.findAllByTestId('ingestion-log-row'), 0);

      await waitFor(() => {
        expect(equipmentCellOf(row)?.textContent).toBe('（削除済みの設備）');
      });
      expect(within(row).queryByTestId('ingestion-log-path')).toBeNull();
      expect(row.textContent).not.toContain('ROBOT-9');
    });

    it('設備に結びつかない失敗（取り込み元単位）は、設備を「—」にし、ファイルのパスを示さない', async () => {
      const { calls } = renderApp(
        LOGS_PATH,
        failureRoutes([
          ingestionLog({
            logId: 'l-u',
            equipmentId: undefined,
            result: 'FAILURE',
            errorMessage: 'ファイルサーバーに接続できませんでした',
          }),
        ]),
      );

      const row = at(await screen.findAllByTestId('ingestion-log-row'), 0);

      expect(equipmentCellOf(row)?.textContent).toBe('—');
      // 設備の状況の応答が届いても、設備に結びつかない失敗には、ファイルのパスを示さない
      await waitFor(() => {
        expect(callsOf(calls, 'GET', '/ingestion/settings').length).toBeGreaterThan(0);
      });
      expect(screen.queryByTestId('ingestion-log-path')).toBeNull();
    });

    it('設備の状況の応答を取得できるまでは、設備を削除済みと示さない', async () => {
      let release: (() => void) | undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      renderApp(LOGS_PATH, {
        ...failureRoutes([ingestionLog({ logId: 'l-w', result: 'FAILURE' })]),
        'GET /ingestion/settings': async () => {
          await gate;
          return jsonResponse(SETTINGS);
        },
      });

      const row = at(await screen.findAllByTestId('ingestion-log-row'), 0);
      expect(equipmentCellOf(row)?.textContent).not.toContain('削除済み');

      release?.();
      await waitFor(() => {
        expect(equipmentCellOf(row)?.textContent).toContain('収穫ロボット1');
      });
    });
  });

  it('連携の結果の語は、連携キューの状態の語と同じ（送信済み・失敗・保留・期限切れ。SC-11-4）', async () => {
    renderApp(
      FEDERATION_PATH,
      baseRoutes({
        'GET /federation/logs': () =>
          jsonResponse({
            items: [
              federationLog({ logId: 'f-a', result: 'SENT' }),
              federationLog({ logId: 'f-b', result: 'FAILED' }),
              federationLog({ logId: 'f-c', result: 'HELD' }),
              federationLog({ logId: 'f-d', result: 'EXPIRED' }),
            ],
            nextCursor: null,
            queue: QUEUE,
          }),
      }),
    );

    const rows = await screen.findAllByTestId('federation-log-row');
    const resultOf = (row: HTMLElement | undefined) =>
      row?.querySelector('.log-result')?.textContent;

    expect(rows.map(resultOf)).toEqual(['送信済み', '失敗', '保留', '期限切れ']);
    expect(screen.getByTestId('queue-SENT').textContent).toContain('送信済み');
    expect(screen.getByTestId('queue-FAILED').textContent).toContain('失敗');
    expect(screen.getByTestId('queue-HELD').textContent).toContain('保留');
    expect(screen.getByTestId('queue-EXPIRED').textContent).toContain('期限切れ');
  });

  it('連携キューの「送信済み」は、90 日で消えた分を含む累計であることを示す（D-30）', async () => {
    renderApp(FEDERATION_PATH, baseRoutes());

    const sent = await screen.findByTestId('queue-SENT');

    expect(sent.textContent).toContain('送信済み（累計）');
    // 累計は、送信済みだけ。ほかの状態は、今の件数
    expect(screen.getByTestId('queue-HELD').textContent).not.toContain('累計');
  });

  it('連携の説明に、保留になる場合（農業情報基盤の停止中、接続先が未設定・無効）と、復旧後に送ること・期限を示す（SC-11-10）', async () => {
    renderApp(FEDERATION_PATH, baseRoutes());

    const section = await screen.findByTestId('federation-section');
    const lead = within(section).getByText(/連携の結果（送信済み・失敗・保留・期限切れ）です/);

    expect(lead.textContent).toContain(
      '農業情報基盤が停止中、または接続先が未設定・無効のときも、保留に',
    );
    expect(lead.textContent).toContain('復旧後');
    expect(lead.textContent).toContain('既定 30 日');
    // 結果の語に「成功」を使わない（「送信に成功したら」は、動作の説明なので、よい）
    expect(lead.textContent).not.toContain('（成功');
  });

  it('ログの表の各セルに、項目名（data-label）を持つ。狭い画面（900px 以下）では、表をログ 1 件ごとのカードにして、項目名を表示するため', async () => {
    renderApp(LOGS_PATH, baseRoutes());

    const [logRow] = await screen.findAllByTestId('ingestion-log-row');

    const labelsOf = (row: HTMLElement | undefined) =>
      [...(row?.querySelectorAll('td') ?? [])].map((cell) => cell.getAttribute('data-label'));
    expect(labelsOf(logRow)).toEqual([
      '日時',
      '取り込み元',
      '設備',
      '結果',
      'ファイル数',
      '取得件数',
      '読み取れなかった数',
      '削除済みの設備',
      'エラー内容',
      '取得したデータ',
    ]);
  });

  it('連携の表の各セルに、項目名（data-label）を持つ（狭い画面で、カードにして、項目名を表示するため）', async () => {
    renderApp(FEDERATION_PATH, baseRoutes());

    const [federationRow] = await screen.findAllByTestId('federation-log-row');

    const labels = [...(federationRow?.querySelectorAll('td') ?? [])].map((cell) =>
      cell.getAttribute('data-label'),
    );
    expect(labels).toHaveLength(4);
    expect(labels.every((label) => label !== null && label !== '')).toBe(true);
  });

  it('取り込みのログから、取得したデータ（計測データの一覧）へ移れる。設備・自動取り込み・実行の日付（日本時間）で絞る。取得件数が 0 の実行は、リンクを出さない', async () => {
    renderApp(
      LOGS_PATH,
      baseRoutes({
        'GET /ingestion/logs': () =>
          jsonResponse({
            items: [
              // 日本時間では、翌日にまたがる実行（UTC 15:00 = 日本時間 0:00）
              ingestionLog({
                startedAt: '2026-10-09T14:59:58.000Z',
                finishedAt: '2026-10-09T15:00:03.000Z',
              }),
              ingestionLog({ logId: 'l-2', recordCount: 0 }),
              ingestionLog({ logId: 'l-3', equipmentId: undefined }),
            ],
            nextCursor: null,
          }),
      }),
    );

    const rows = await screen.findAllByTestId('ingestion-log-row');

    const link = within(at(rows, 0)).getByRole('link', { name: '一覧で見る' });
    expect(link.getAttribute('href')).toBe(
      '/observations?source=AUTO_IMPORT&equipmentId=ROBOT-1&from=2026-10-09&to=2026-10-10',
    );
    expect(within(at(rows, 1)).queryByRole('link', { name: '一覧で見る' })).toBeNull();
    // 設備に結びつかないログは、設備を指定しない
    expect(within(at(rows, 2)).getByRole('link', { name: '一覧で見る' }).getAttribute('href')).toBe(
      '/observations?source=AUTO_IMPORT&from=2026-10-09&to=2026-10-09',
    );
  });

  it('取り込みのログがなければ、その旨を表示する', async () => {
    renderApp(
      LOGS_PATH,
      baseRoutes({
        'GET /ingestion/logs': () => jsonResponse({ items: [], nextCursor: null }),
      }),
    );
    expect((await screen.findByTestId('ingestion-logs-empty')).textContent).toBe(
      '取り込みのログはありません。',
    );
  });

  it('連携の記録がなければ、その旨を表示する', async () => {
    renderApp(
      FEDERATION_PATH,
      baseRoutes({
        'GET /federation/logs': () => jsonResponse({ items: [], nextCursor: null, queue: QUEUE }),
      }),
    );
    expect((await screen.findByTestId('federation-logs-empty')).textContent).toBe(
      '連携の記録はありません。',
    );
  });

  it('閲覧の権限（ingestion:read）がなければ（一般）、取り込みのログの画面で、取り込みの設定・ログを取得せず、ハウス別の取り込みの記録を表示する', async () => {
    const { calls } = renderApp(
      LOGS_PATH,
      baseRoutes({
        'GET /ingestion/facility-logs': () => jsonResponse({ items: [], nextCursor: null }),
      }),
      { login: READ_ONLY_LOGIN },
    );

    expect((await screen.findByTestId('facility-ingestion')).textContent).toContain(
      '閲覧できるハウスの取り込みの記録はありません',
    );
    expect(screen.queryByTestId('source-robot')).toBeNull();
    expect(screen.queryByTestId('permission-notice')).toBeNull();
    expect(calls.filter((call) => call.path.startsWith('/ingestion/settings'))).toEqual([]);
    expect(calls.filter((call) => call.path === '/ingestion/logs')).toEqual([]);
  });

  it('閲覧の権限がなければ（一般）、農業情報基盤連携の画面で、連携のログを取得せず、ハウス別の連携の記録を表示する', async () => {
    const { calls } = renderApp(
      FEDERATION_PATH,
      baseRoutes({
        'GET /federation/facility-logs': () => jsonResponse({ items: [], nextCursor: null }),
      }),
      { login: READ_ONLY_LOGIN },
    );

    expect((await screen.findByTestId('facility-federation')).textContent).toContain(
      '閲覧できるハウスの連携の記録はありません',
    );
    expect(calls.filter((call) => call.path === '/federation/logs')).toEqual([]);
  });

  it('閲覧の権限がなければ（一般）、取り込み状況の URL は、取り込みのログへ移す', async () => {
    renderApp(
      STATUS_PATH,
      baseRoutes({
        'GET /ingestion/facility-logs': () => jsonResponse({ items: [], nextCursor: null }),
      }),
      { login: READ_ONLY_LOGIN },
    );

    expect(await screen.findByTestId('facility-ingestion')).toBeDefined();
    expect(window.location.pathname).toBe('/settings/ingestion/logs');
  });

  it('分割前の URL に、ログの絞り込みの条件が付いていれば、条件ごと、取り込みのログへ移す', async () => {
    renderApp(`${STATUS_PATH}?result=FAILURE&equipment=ROBOT-01`, baseRoutes());

    await screen.findByTestId('ingestion-logs');
    expect(window.location.pathname).toBe('/settings/ingestion/logs');
    expect(window.location.search).toContain('result=FAILURE');
    expect(window.location.search).toContain('equipment=ROBOT-01');
  });

  it('閲覧の権限だけがあれば、参照のみ（自動取り込みの状態は表で見られるが、即時取得の操作を表示しない。接続設定のリンクは、参照のために示す）', async () => {
    renderApp('/settings/ingestion', baseRoutes(), { login: loginWith(['ingestion:read']) });
    const robot = await screen.findByTestId('source-robot');
    expect(screen.getByTestId('permission-notice').textContent).toContain('権限がありません');
    expect(within(robot).queryByRole('checkbox')).toBeNull();
    expect(within(robot).queryByRole('button', { name: '設定を保存' })).toBeNull();
    expect(within(robot).queryByRole('button', { name: /即時取得/ })).toBeNull();
    expect(within(robot).queryByRole('button', { name: /接続テスト/ })).toBeNull();
    expect(within(robot).getByTestId('equipment-auto-ROBOT-1').textContent).toBe('有効');
    expect(within(robot).getByTestId('equipment-configure-ROBOT-1')).toBeDefined();
  });

  it('設定の権限だけがある場合は、即時取得（設備ごと・すべての設備）を表示しない。実行の権限がある場合は、設備ごとの即時取得と、すべての設備の即時取得ができる。接続テストは、取り込み状況にない', async () => {
    const view = renderApp('/settings/ingestion', baseRoutes(), {
      login: loginWith(['ingestion:read', 'ingestion:configure']),
    });
    const robot = await screen.findByTestId('source-robot');
    expect(within(robot).queryByRole('button', { name: '設定を保存' })).toBeNull();
    expect(within(robot).queryByRole('button', { name: /接続テスト/ })).toBeNull();
    expect(within(robot).queryByRole('button', { name: /即時取得/ })).toBeNull();
    view.unmount();

    renderApp('/settings/ingestion', baseRoutes(), {
      login: loginWith(['ingestion:read', 'ingestion:run']),
    });
    const robotRun = await screen.findByTestId('source-robot');
    expect(within(robotRun).queryByRole('button', { name: '設定を保存' })).toBeNull();
    expect(within(robotRun).queryByRole('button', { name: /接続テスト/ })).toBeNull();
    expect(within(robotRun).getByRole('button', { name: '収穫ロボット1を即時取得' })).toBeDefined();
    expect(within(robotRun).getByRole('button', { name: 'すべての設備を即時取得' })).toBeDefined();
  });

  it('設備ごとの表に、「自動取り込み」の列を示す（有効、または、無効（手動のみ））。取り込み元ごとの有効／無効の保存は、なくなった（設定は、設備ごとの接続設定）', async () => {
    const { calls } = renderApp('/settings/ingestion', baseRoutes());
    await screen.findByTestId('source-robot');

    const robotTable = within(card('robot')).getByRole('table', {
      name: 'ロボットデータの設備ごとの接続と状況',
    });
    expect(
      within(robotTable)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toContain('自動取り込み');
    expect(screen.getByTestId('equipment-auto-ROBOT-1').textContent).toBe('有効');
    expect(screen.getByTestId('equipment-auto-ROBOT-2').textContent).toBe('有効');
    expect(
      screen.getByTestId('equipment-auto-ROBOT-1').closest('td')?.getAttribute('data-label'),
    ).toBe('自動取り込み');
    fireEvent.click(screen.getByRole('tab', { name: '環境センサーデータ' }));
    expect((await screen.findByTestId('equipment-auto-SENSOR-1')).textContent).toBe(
      '無効（手動のみ）',
    );
    // 取り込み元ごとの設定の保存の API は、呼ばない
    expect(callsOf(calls, 'PUT', '/ingestion/settings')).toEqual([]);
  });

  it('即時取得: 削除済みの設備のレコードがあれば、「削除済みの設備の記録 N 件」を、読み取れなかった記録と別に示す（0 件のときは示さない）', async () => {
    renderApp(
      '/settings/ingestion',
      baseRoutes({
        'POST /ingestion/robot/run': () =>
          jsonResponse({
            sourceId: 'robot',
            result: 'SUCCESS',
            filesProcessed: 1,
            recordCount: 4,
            rejectedCount: 0,
            deletedEquipmentCount: 2,
            attempts: 1,
          }),
      }),
    );
    const robot = await screen.findByTestId('source-robot');

    fireEvent.click(within(robot).getByRole('button', { name: 'すべての設備を即時取得' }));

    expect((await screen.findByTestId('result-robot')).textContent).toBe(
      '取得しました（成功）: ファイル 1 件、取り込み 4 件、読み取れなかった記録 0 件、削除済みの設備の記録 2 件',
    );
  });

  it('設備の行の「即時取得」: その設備だけを取り込む（本文の equipmentId）。結果は、設備名つきで、そのタブの結果の通知に示し、状況を読み直す。ほかの設備の行には、結果を出さない', async () => {
    const { calls } = renderApp(
      '/settings/ingestion',
      baseRoutes({
        'POST /ingestion/robot/run': () =>
          jsonResponse({
            sourceId: 'robot',
            result: 'SUCCESS',
            filesProcessed: 1,
            recordCount: 3,
            rejectedCount: 0,
            attempts: 1,
          }),
      }),
    );
    const robot = await screen.findByTestId('source-robot');
    const settingsCalls = callsOf(calls, 'GET', '/ingestion/settings').length;

    const button = within(robot).getByRole('button', { name: '収穫ロボット1を即時取得' });
    expect(button.textContent).toBe('即時取得');
    fireEvent.click(button);

    const message = await screen.findByTestId('result-robot');
    expect(message.textContent).toBe(
      '収穫ロボット1を取得しました（成功）: ファイル 1 件、取り込み 3 件、読み取れなかった記録 0 件',
    );
    const runs = callsOf(calls, 'POST', '/ingestion/robot/run');
    expect(runs).toHaveLength(1);
    expect(runs[0]?.body).toEqual({ equipmentId: 'ROBOT-1' });
    await waitFor(() => {
      expect(callsOf(calls, 'GET', '/ingestion/settings').length).toBeGreaterThan(settingsCalls);
    });
  });

  it('「すべての設備を即時取得」は、設備を指定せず（本文なし）、取り込み元全体を取り込む。結果の文に、設備名は入れない', async () => {
    const { calls } = renderApp(
      '/settings/ingestion',
      baseRoutes({
        'POST /ingestion/robot/run': () =>
          jsonResponse({
            sourceId: 'robot',
            result: 'SUCCESS',
            filesProcessed: 2,
            recordCount: 5,
            rejectedCount: 0,
            attempts: 1,
          }),
      }),
    );
    const robot = await screen.findByTestId('source-robot');

    fireEvent.click(within(robot).getByRole('button', { name: 'すべての設備を即時取得' }));

    expect((await screen.findByTestId('result-robot')).textContent).toMatch(/^取得しました（/);
    const runs = callsOf(calls, 'POST', '/ingestion/robot/run');
    expect(runs).toHaveLength(1);
    expect(runs[0]?.body).toBeUndefined();
  });

  it('ファイルのパスがない設備の行の「即時取得」は、押せない（理由を title と近くの文で示す）', async () => {
    renderApp('/settings/ingestion', baseRoutes());
    const robot = await screen.findByTestId('source-robot');

    const button = within(robot).getByRole<HTMLButtonElement>('button', {
      name: '収穫ロボット2を即時取得',
    });
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('title')).toContain('ファイルのパスが設定されていません');
    expect(within(robot).getByTestId('equipment-nopath-ROBOT-2').textContent).toBe(
      'ファイルのパス未設定',
    );
    // ファイルのパスがある設備は、押せる
    expect(
      within(robot).getByRole<HTMLButtonElement>('button', { name: '収穫ロボット1を即時取得' })
        .disabled,
    ).toBe(false);
  });

  it('設備の行の即時取得に失敗した場合（API のエラー）は、エラーを表示する', async () => {
    renderApp(
      '/settings/ingestion',
      baseRoutes({
        'POST /ingestion/robot/run': () =>
          errorBody(400, 'VALIDATION_ERROR', 'ファイルのパスが設定されていません'),
      }),
    );
    const robot = await screen.findByTestId('source-robot');

    fireEvent.click(within(robot).getByRole('button', { name: '収穫ロボット1を即時取得' }));

    expect((await within(robot).findByRole('alert')).textContent).toBe(
      'ファイルのパスが設定されていません',
    );
  });

  it.each([
    ['SUCCESS', '成功', 'form-success'],
    ['PARTIAL', '一部成功', 'form-success'],
    ['FAILURE', '失敗', 'form-error'],
  ])(
    '即時取得（%s）: 結果と件数を示し、取り込みの状況を読み直す',
    async (result, label, className) => {
      const { calls } = renderApp(
        '/settings/ingestion',
        baseRoutes({
          'POST /ingestion/robot/run': () =>
            jsonResponse({
              sourceId: 'robot',
              result,
              filesProcessed: 2,
              recordCount: 10,
              rejectedCount: 3,
              attempts: 1,
            }),
        }),
      );
      const robot = await screen.findByTestId('source-robot');
      const settingsCalls = callsOf(calls, 'GET', '/ingestion/settings').length;

      fireEvent.click(within(robot).getByRole('button', { name: 'すべての設備を即時取得' }));

      const message = await screen.findByTestId('result-robot');
      expect(message.textContent).toBe(
        `取得しました（${label}）: ファイル 2 件、取り込み 10 件、読み取れなかった記録 3 件`,
      );
      expect(message.className).toContain(className);
      await waitFor(() => {
        expect(callsOf(calls, 'GET', '/ingestion/settings').length).toBeGreaterThan(settingsCalls);
      });
    },
  );

  it('即時取得に失敗した場合（API のエラー）は、エラーを表示し、状況を読み直す', async () => {
    renderApp(
      '/settings/ingestion',
      baseRoutes({
        'POST /ingestion/robot/run': () => errorBody(409, 'CONFLICT', '取り込みを実行中です。'),
      }),
    );
    const robot = await screen.findByTestId('source-robot');
    fireEvent.click(within(robot).getByRole('button', { name: 'すべての設備を即時取得' }));
    expect((await within(robot).findByRole('alert')).textContent).toBe('取り込みを実行中です。');
  });

  it('操作の実行中は、実行している操作のボタンだけに「取得中…」と出す（ほかのボタンは、名称のまま使えなくする）', async () => {
    let finish: (response: Response) => void = () => undefined;
    const pending = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    renderApp(
      '/settings/ingestion',
      baseRoutes({
        'POST /ingestion/robot/run': () => pending,
      }),
    );
    const robot = await screen.findByTestId('source-robot');

    // すべての設備の即時取得の実行中: 設備の行のボタンに「取得中…」と出さず、使えなくする
    fireEvent.click(within(robot).getByRole('button', { name: 'すべての設備を即時取得' }));
    await waitFor(() => {
      expect(buttonOf(robot, '取得中…').disabled).toBe(true);
    });
    expect(buttonOf(robot, '収穫ロボット1を即時取得').disabled).toBe(true);
    expect(within(robot).getByTestId('equipment-run-button-ROBOT-1').textContent).toBe('即時取得');
    expect(within(robot).queryByRole('button', { name: '設定を保存' })).toBeNull();
    finish(
      jsonResponse({
        sourceId: 'robot',
        result: 'SUCCESS',
        filesProcessed: 0,
        recordCount: 0,
        rejectedCount: 0,
        attempts: 1,
      }),
    );
    await screen.findByTestId('result-robot');
  });

  it('設備の行の即時取得の実行中は、その行のボタンだけに「取得中…」と出し（aria-busy）、二重実行を防ぐ（ほかの操作も止める）', async () => {
    let finish: (response: Response) => void = () => undefined;
    const pending = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    const { calls } = renderApp(
      '/settings/ingestion',
      baseRoutes({
        'POST /ingestion/robot/run': () => pending,
      }),
    );
    const robot = await screen.findByTestId('source-robot');

    fireEvent.click(within(robot).getByRole('button', { name: '収穫ロボット1を即時取得' }));
    await waitFor(() => {
      expect(within(robot).getByTestId('equipment-run-button-ROBOT-1').textContent).toBe('取得中…');
    });
    const rowButton = buttonOf(robot, '収穫ロボット1を即時取得');
    expect(rowButton.disabled).toBe(true);
    expect(rowButton.getAttribute('aria-busy')).toBe('true');
    // ほかの設備の行・すべての設備のボタンには、実行中の表示を出さない（操作は止める）
    expect(buttonOf(robot, 'すべての設備を即時取得').disabled).toBe(true);
    fireEvent.click(rowButton);
    expect(callsOf(calls, 'POST', '/ingestion/robot/run')).toHaveLength(1);
    finish(
      jsonResponse({
        sourceId: 'robot',
        result: 'SUCCESS',
        filesProcessed: 1,
        recordCount: 1,
        rejectedCount: 0,
        attempts: 1,
      }),
    );
    await screen.findByTestId('result-robot');
    await waitFor(() => {
      expect(buttonOf(robot, '収穫ロボット1を即時取得').disabled).toBe(false);
    });
    expect(within(robot).queryByText('取得中…')).toBeNull();
  });

  it('ログは、設備・結果・期間（日本時間の日付）で絞り込める。API の条件と URL に反映し、1 ページ 20 件', async () => {
    const { calls } = renderApp(LOGS_PATH, baseRoutes());
    await screen.findAllByTestId('ingestion-log-row');
    const section = screen.getByTestId('ingestion-logs');
    const lastQuery = () => callsOf(calls, 'GET', '/ingestion/logs').at(-1)?.query;
    expect(lastQuery()?.get('limit')).toBe('20');

    // 設備の選択肢は、取り込み元の設備（設定・状況の応答の、設備ごとの一覧）
    const equipment = within(section).getByLabelText<HTMLSelectElement>('設備');
    expect([...equipment.options].map((option) => option.textContent)).toEqual([
      'すべて',
      '収穫ロボット1',
      '収穫ロボット2',
      '環境センサー1',
    ]);
    fireEvent.change(equipment, { target: { value: 'ROBOT-1' } });
    await waitFor(() => {
      expect(lastQuery()?.get('equipmentId')).toBe('ROBOT-1');
    });
    fireEvent.change(within(section).getByLabelText('結果'), { target: { value: 'FAILURE' } });
    fireEvent.change(within(section).getByLabelText('期間（開始日）'), {
      target: { value: '2026-10-09' },
    });
    fireEvent.change(within(section).getByLabelText('期間（終了日）'), {
      target: { value: '2026-10-10' },
    });

    await waitFor(() => {
      expect(lastQuery()?.get('from')).toBe('2026-10-08T15:00:00.000Z');
    });
    expect(lastQuery()?.get('to')).toBe('2026-10-10T14:59:59.999Z');
    expect(lastQuery()?.get('equipmentId')).toBe('ROBOT-1');
    expect(lastQuery()?.get('result')).toBe('FAILURE');
    expect(lastQuery()?.has('sourceId')).toBe(false);
    expect(window.location.search).toContain('equipment=ROBOT-1');
    expect(window.location.search).toContain('result=FAILURE');
    expect(window.location.search).toContain('from=2026-10-09');
    expect(window.location.search).toContain('to=2026-10-10');
  });

  it('絞り込みの条件を変えると、1 ページ目に戻る（次のページのカーソルを引き継がない）', async () => {
    const { calls } = renderApp(
      LOGS_PATH,
      baseRoutes({
        'GET /ingestion/logs': (request) =>
          jsonResponse({
            items: [ingestionLog()],
            nextCursor: request.query.get('cursor') === null ? 'log-2' : null,
          }),
      }),
    );
    await screen.findAllByTestId('ingestion-log-row');
    const section = screen.getByTestId('ingestion-logs');
    fireEvent.click(within(section).getByRole('button', { name: '次へ' }));
    await waitFor(() => {
      expect(within(section).getByTestId('pager-page').textContent).toBe('2');
    });

    fireEvent.change(within(section).getByLabelText('結果'), { target: { value: 'SUCCESS' } });

    await waitFor(() => {
      expect(within(section).getByTestId('pager-page').textContent).toBe('1');
    });
    const last = callsOf(calls, 'GET', '/ingestion/logs').at(-1)?.query;
    expect(last?.get('result')).toBe('SUCCESS');
    expect(last?.has('cursor')).toBe(false);
  });

  it('取り込み元ごとに、設備ごとの最終の実行（日時・結果・最後にデータが取れた日時）を表示する。一度も実行していない設備は、その旨', async () => {
    renderApp('/settings/ingestion', baseRoutes());

    const robot1 = await screen.findByTestId('equipment-run-ROBOT-1');
    const robot2 = screen.getByTestId('equipment-run-ROBOT-2');

    expect(within(robot1).getByText('収穫ロボット1')).toBeDefined();
    expect(robot1.textContent).toContain('失敗');
    expect(robot1.textContent).toContain('2026/10/09 11:00:00');
    expect(robot1.textContent).toContain('2026/10/09 09:30:00');
    expect(robot2.textContent).toContain('まだ実行していません');
    fireEvent.click(screen.getByRole('tab', { name: '環境センサーデータ' }));
    expect((await screen.findByTestId('equipment-run-SENSOR-1')).textContent).toContain(
      'まだ実行していません',
    );
  });

  it('取り込みのログのページ分割: 次へ・前へで、カーソルを使って移動する', async () => {
    const { calls } = renderApp(
      LOGS_PATH,
      baseRoutes({
        'GET /ingestion/logs': (request) =>
          jsonResponse({
            items: [ingestionLog()],
            nextCursor: request.query.get('cursor') === null ? 'log-2' : null,
          }),
      }),
    );
    await screen.findAllByTestId('ingestion-log-row');
    const logs = screen.getByTestId('ingestion-logs');

    fireEvent.click(within(logs).getByRole('button', { name: '次へ' }));
    await waitFor(() => {
      expect(within(logs).getByTestId('pager-page').textContent).toBe('2');
    });
    expect(callsOf(calls, 'GET', '/ingestion/logs').at(-1)?.query.get('cursor')).toBe('log-2');

    fireEvent.click(within(logs).getByRole('button', { name: '前へ' }));
    await waitFor(() => {
      expect(within(logs).getByTestId('pager-page').textContent).toBe('1');
    });
  });

  it('連携の記録のページ分割: 次へ・前へで、カーソルを使って移動する', async () => {
    const { calls } = renderApp(
      FEDERATION_PATH,
      baseRoutes({
        'GET /federation/logs': (request) =>
          jsonResponse({
            items: [federationLog()],
            nextCursor: request.query.get('cursor') === null ? 'fed-2' : null,
            queue: QUEUE,
          }),
      }),
    );
    await screen.findAllByTestId('federation-log-row');
    const federation = screen.getByTestId('federation-section');

    fireEvent.click(within(federation).getByRole('button', { name: '次へ' }));
    await waitFor(() => {
      expect(within(federation).getByTestId('pager-page').textContent).toBe('2');
    });
    expect(callsOf(calls, 'GET', '/federation/logs').at(-1)?.query.get('cursor')).toBe('fed-2');

    fireEvent.click(within(federation).getByRole('button', { name: '前へ' }));
    await waitFor(() => {
      expect(within(federation).getByTestId('pager-page').textContent).toBe('1');
    });
  });

  it('「最新の状況を読み込む」で、取り込み状況（設定・状況）を読み直す', async () => {
    const { calls } = renderApp(STATUS_PATH, baseRoutes());
    await screen.findByTestId('source-robot');
    const before = callsOf(calls, 'GET', '/ingestion/settings').length;

    fireEvent.click(screen.getByRole('button', { name: '最新の状況を読み込む' }));

    await waitFor(() => {
      expect(callsOf(calls, 'GET', '/ingestion/settings').length).toBeGreaterThan(before);
    });
  });

  it('「最新の状況を読み込む」: 読み込み中は、ボタンに aria-busy と「読み込み中…」を示して押せなくし、終わったら「最新の状況を読み込みました（時刻 HH:MM:SS）。」を role="status" で示す。次に押すと、前の通知を消す', async () => {
    let finish: (response: Response) => void = () => undefined;
    let hold = false;
    const { calls } = renderApp(
      STATUS_PATH,
      baseRoutes({
        'GET /ingestion/settings': () =>
          hold
            ? new Promise<Response>((resolve) => {
                finish = resolve;
              })
            : jsonResponse(SETTINGS),
      }),
    );
    await screen.findByTestId('source-robot');
    expect(screen.queryByTestId('ingestion-reload-result')).toBeNull();
    const before = callsOf(calls, 'GET', '/ingestion/settings').length;
    hold = true;

    fireEvent.click(screen.getByRole('button', { name: '最新の状況を読み込む' }));

    const busy = await screen.findByRole('button', { name: '読み込み中…' });
    expect(busy.getAttribute('aria-busy')).toBe('true');
    expect(busy.getAttribute('aria-disabled')).toBe('true');
    // 読み込み中の再度の押下は、読み込みを増やさない
    fireEvent.click(busy);
    expect(callsOf(calls, 'GET', '/ingestion/settings').length).toBe(before + 1);
    expect(screen.queryByTestId('ingestion-reload-result')).toBeNull();

    hold = false;
    finish(jsonResponse(SETTINGS));

    const notice = await screen.findByTestId('ingestion-reload-result');
    expect(notice.getAttribute('role')).toBe('status');
    expect(notice.textContent).toMatch(/^最新の状況を読み込みました（時刻 \d{2}:\d{2}:\d{2}）。$/);
    expect(notice.className).toContain('form-success');
    const button = screen.getByRole('button', { name: '最新の状況を読み込む' });
    expect(button.getAttribute('aria-busy')).toBe('false');
  });

  it('「最新の状況を読み込む」に失敗したら、エラーを示す（読み込みました、とは示さない）', async () => {
    let fail = false;
    renderApp(
      STATUS_PATH,
      baseRoutes({
        'GET /ingestion/settings': () =>
          fail ? errorBody(500, 'INTERNAL_ERROR', '読み込めません') : jsonResponse(SETTINGS),
      }),
    );
    await screen.findByTestId('source-robot');
    fail = true;

    fireEvent.click(screen.getByRole('button', { name: '最新の状況を読み込む' }));

    const notice = await screen.findByTestId('ingestion-reload-result');
    expect(notice.textContent).toContain('最新の状況を読み込めませんでした');
    expect(notice.className).toContain('form-error');
    expect(notice.textContent).not.toContain('読み込みました');
  });

  it('取り込みのログ・農業情報基盤連携でも、「最新の状況を読み込む」で、その画面のログを読み直す', async () => {
    const logs = renderApp(LOGS_PATH, baseRoutes());
    await screen.findAllByTestId('ingestion-log-row');
    const logsBefore = callsOf(logs.calls, 'GET', '/ingestion/logs').length;
    fireEvent.click(screen.getByRole('button', { name: '最新の状況を読み込む' }));
    await waitFor(() => {
      expect(callsOf(logs.calls, 'GET', '/ingestion/logs').length).toBeGreaterThan(logsBefore);
    });
    logs.unmount();

    window.history.pushState(null, '', '/');
    const federation = renderApp(FEDERATION_PATH, baseRoutes());
    await screen.findAllByTestId('federation-log-row');
    const federationBefore = callsOf(federation.calls, 'GET', '/federation/logs').length;
    fireEvent.click(screen.getByRole('button', { name: '最新の状況を読み込む' }));
    await waitFor(() => {
      expect(callsOf(federation.calls, 'GET', '/federation/logs').length).toBeGreaterThan(
        federationBefore,
      );
    });
  });

  it.each([
    [
      '取り込みのログ',
      LOGS_PATH,
      'GET /ingestion/logs',
      'ingestion-logs-reload',
      'ingestion-log-row',
    ],
    [
      '農業情報基盤連携',
      FEDERATION_PATH,
      'GET /federation/logs',
      'federation-reload',
      'federation-log-row',
    ],
  ])(
    '%s: 「最新の状況を読み込む」は、読み込み中を示して押せなくし、終わったら、読み込んだ時刻を示す。失敗したら、失敗を示す',
    async (_name, path, route, buttonId, rowId) => {
      let mode: 'ok' | 'hold' | 'fail' = 'ok';
      let finish: () => void = () => undefined;
      const normal = baseRoutes()[route];
      const { calls } = renderApp(
        path,
        baseRoutes({
          [route]: (request) =>
            mode === 'hold'
              ? new Promise<Response>((resolve) => {
                  finish = () => {
                    resolve(normal?.(request) as Response);
                  };
                })
              : mode === 'fail'
                ? errorBody(500, 'INTERNAL_ERROR', '読み込めません')
                : normal?.(request),
        }),
      );
      await screen.findAllByTestId(rowId);
      const resultId = `${buttonId}-result`;
      expect(screen.queryByTestId(resultId)).toBeNull();
      const apiPath = route.replace('GET ', '');
      const before = callsOf(calls, 'GET', apiPath).length;

      mode = 'hold';
      fireEvent.click(screen.getByTestId(buttonId));
      const busy = await screen.findByRole('button', { name: '読み込み中…' });
      expect(busy.getAttribute('aria-busy')).toBe('true');
      expect(busy.getAttribute('aria-disabled')).toBe('true');
      // 読み込み中の再度の押下は、読み込みを増やさない
      fireEvent.click(busy);
      expect(callsOf(calls, 'GET', apiPath).length).toBe(before + 1);
      expect(screen.queryByTestId(resultId)).toBeNull();

      mode = 'ok';
      finish();
      const notice = await screen.findByTestId(resultId);
      expect(notice.getAttribute('role')).toBe('status');
      expect(notice.textContent).toMatch(
        /^最新の状況を読み込みました（時刻 \d{2}:\d{2}:\d{2}）。$/,
      );
      expect(notice.className).toContain('form-success');
      expect(screen.getByTestId(buttonId).getAttribute('aria-busy')).toBe('false');

      mode = 'fail';
      fireEvent.click(screen.getByTestId(buttonId));
      await waitFor(() => {
        expect(screen.getByTestId(resultId).className).toContain('form-error');
      });
      expect(screen.getByTestId(resultId).textContent).toContain(
        '最新の状況を読み込めませんでした',
      );
    },
  );

  it.each([
    ['取り込み状況', STATUS_PATH, '設定を取得できません'],
    ['取り込みのログ', LOGS_PATH, 'ログを取得できません'],
    ['農業情報基盤連携', FEDERATION_PATH, '連携を取得できません'],
  ])('%s: 取得に失敗した場合は、エラーを表示する', async (_name, path, message) => {
    renderApp(path, {
      'GET /ingestion/settings': () => errorBody(500, 'INTERNAL_ERROR', '設定を取得できません'),
      'GET /ingestion/logs': () => errorBody(500, 'INTERNAL_ERROR', 'ログを取得できません'),
      'GET /federation/logs': () => errorBody(500, 'INTERNAL_ERROR', '連携を取得できません'),
    });

    await waitFor(() => {
      const texts = screen.getAllByRole('alert').map((node) => node.textContent);
      expect(texts.some((text) => text.includes(message))).toBe(true);
    });
  });
});

/** 取り込み元ごとの設備の状況（設備ごとの接続・停止中の判定の確認用）。 */
function equipmentStatus(overrides: Record<string, unknown> = {}) {
  return {
    equipmentId: 'ROBOT-01',
    name: '収穫ロボット1',
    sourceFilePath: '/data/robot-01.json',
    connection: EQUIPMENT_CONNECTION,
    // 停止中の基準（分）は、サーバーが、設備の取得間隔 × 倍数（最低 3 分）で計算して返す。ロボットの既定（1 分 × 3）は、最低の 3 分
    staleThresholdMinutes: 3,
    autoIngestEnabled: true,
    credentials: { state: 'CONFIGURED', updatedAt: '2026-10-09T03:00:00.000Z' },
    lastStartedAt: null,
    lastResult: null,
    lastSuccessAt: null,
    lastDataAt: null,
    ...overrides,
  };
}

/** 現在から、指定の分だけ前の日時（ISO）。 */
function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

function settingsRoutes(
  equipment: readonly unknown[],
  sourceOverrides: Record<string, unknown> = {},
  extra: Routes = {},
): Routes {
  return baseRoutes({
    'GET /ingestion/settings': () =>
      jsonResponse({ sources: [source({ equipment, ...sourceOverrides })] }),
    ...extra,
  });
}

describe('SC-11: 設備ごとの接続と状況の表（ADR-0026）', () => {
  it('取り込み元ごとに、設備ごとの表を示す: 設備名・自動取り込み・最終の実行・結果・最後にデータが取れた日時・操作。ファイルのパス・接続先・認証情報の列は、ない（接続設定のダイアログで確認する）', async () => {
    renderApp('/settings/ingestion', baseRoutes());

    const robot1 = await screen.findByTestId('equipment-run-ROBOT-1');
    const table = within(screen.getByTestId('source-robot')).getByRole('table', {
      name: 'ロボットデータの設備ごとの接続と状況',
    });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['設備', '自動取り込み', '最終の実行（結果）', '最後にデータが取れた日時', '操作']);
    expect(within(robot1).getByText('収穫ロボット1')).toBeDefined();
    expect(within(robot1).queryByTestId('equipment-path-ROBOT-1')).toBeNull();
    expect(within(robot1).queryByTestId('equipment-target-ROBOT-1')).toBeNull();
    expect(within(robot1).queryByTestId('equipment-credentials-ROBOT-1')).toBeNull();
    expect(robot1.textContent).not.toContain('/data/robot-1.json');
    expect(robot1.textContent).not.toContain('fileserver.example.ac.jp');
    expect(within(robot1).getByTestId('equipment-result-ROBOT-1').textContent).toBe('失敗');
    expect(within(robot1).getByTestId('equipment-data-ROBOT-1').textContent).toBe(
      '2026/10/09 09:30:00',
    );
    // 表の各セルは、項目名（data-label）を持つ（狭い画面で、カードにするため）
    expect(
      [...robot1.querySelectorAll('td')].every((cell) => cell.getAttribute('data-label') !== null),
    ).toBe(true);
  });

  it('設備ごとの表の枠は、PC 画面でデータ行をスクロールし、ヘッダーを固定する共通の部品（list-table-scroll）を使う', async () => {
    renderApp('/settings/ingestion', baseRoutes());

    const frame = await screen.findByTestId('equipment-table-robot');

    expect(frame.className).toContain('list-table-scroll');
    expect(within(frame).getByRole('table')).toBeDefined();
  });

  it('ファイルのパスがない設備の行は、「即時取得」を押せず、その理由を示す。設備がない取り込み元には、表の代わりに、その旨を示す', async () => {
    renderApp('/settings/ingestion', baseRoutes());

    const robot2 = await screen.findByTestId('equipment-run-ROBOT-2');

    expect(within(robot2).getByTestId('equipment-nopath-ROBOT-2').textContent).toBe(
      'ファイルのパス未設定',
    );
    expect(within(robot2).queryByTestId('equipment-target-ROBOT-2')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'custom-source' }));
    expect((await screen.findByTestId('equipment-empty-custom-source')).textContent).toContain(
      '設備（ロボット・環境センサー）が登録されていません',
    );
  });

  it('停止中: 最後にデータが取れてから、サーバーが返す設備の基準（staleThresholdMinutes）を超えた設備に「停止中」を示す', async () => {
    renderApp(
      '/settings/ingestion',
      settingsRoutes([
        // 基準（3 分）を超えた
        equipmentStatus({ equipmentId: 'ROBOT-OLD', name: '古い', lastDataAt: minutesAgo(10) }),
        // 基準以内
        equipmentStatus({ equipmentId: 'ROBOT-NEW', name: '新しい', lastDataAt: minutesAgo(1) }),
        // まだ 1 件もデータがない（判定しない）
        equipmentStatus({ equipmentId: 'ROBOT-NONE', name: 'なし', lastDataAt: null }),
        // ファイルのパスを持たない（取り込みの対象ではない）
        equipmentStatus({
          equipmentId: 'ROBOT-NOPATH',
          name: 'パスなし',
          sourceFilePath: undefined,
          lastDataAt: minutesAgo(600),
        }),
      ]),
    );

    await screen.findByTestId('equipment-run-ROBOT-OLD');

    const stopped = screen.getByTestId('equipment-stopped-ROBOT-OLD');
    expect(stopped.textContent).toBe('停止中');
    expect(stopped.getAttribute('title')).toContain('基準（3 分）');
    expect(screen.queryByTestId('equipment-stopped-ROBOT-NEW')).toBeNull();
    expect(screen.queryByTestId('equipment-stopped-ROBOT-NONE')).toBeNull();
    expect(screen.queryByTestId('equipment-stopped-ROBOT-NOPATH')).toBeNull();
  });

  it('停止中の基準は、設備ごとに、サーバーが返す値（staleThresholdMinutes）を使う。基準が来ない設備は、判定しない', async () => {
    renderApp(
      '/settings/ingestion',
      settingsRoutes([
        // 基準 30 分: 20 分前は、停止中ではない
        equipmentStatus({ staleThresholdMinutes: 30, lastDataAt: minutesAgo(20) }),
        // 基準 3 分: 20 分前は、停止中
        equipmentStatus({
          equipmentId: 'ROBOT-SHORT',
          name: '短い',
          staleThresholdMinutes: 3,
          lastDataAt: minutesAgo(20),
        }),
        // 基準が来ない（サーバーが返さない）: 判定しない
        equipmentStatus({
          equipmentId: 'ROBOT-NOTHRESHOLD',
          name: '基準なし',
          staleThresholdMinutes: undefined,
          lastDataAt: minutesAgo(600),
        }),
      ]),
    );

    await screen.findByTestId('equipment-run-ROBOT-01');

    expect(screen.queryByTestId('equipment-stopped-ROBOT-01')).toBeNull();
    expect(screen.getByTestId('equipment-stopped-ROBOT-SHORT')).toBeDefined();
    expect(screen.queryByTestId('equipment-stopped-ROBOT-NOTHRESHOLD')).toBeNull();
  });

  it('停止中の基準（環境センサー）: サーバーが返す 15 分。14 分前は停止中ではなく、16 分前は停止中。表示にも、その基準を使う', async () => {
    renderApp(
      '/settings/ingestion',
      baseRoutes({
        'GET /ingestion/settings': () =>
          jsonResponse({
            sources: [
              source({
                sourceId: 'environment-sensor',
                kind: 'SENSOR',
                equipment: [
                  equipmentStatus({
                    equipmentId: 'SENSOR-A',
                    name: 'センサーA',
                    staleThresholdMinutes: 15,
                    lastDataAt: minutesAgo(14),
                  }),
                  equipmentStatus({
                    equipmentId: 'SENSOR-B',
                    name: 'センサーB',
                    staleThresholdMinutes: 15,
                    lastDataAt: minutesAgo(16),
                  }),
                ],
              }),
            ],
          }),
      }),
    );

    await screen.findByTestId('equipment-run-SENSOR-A');

    expect(screen.queryByTestId('equipment-stopped-SENSOR-A')).toBeNull();
    expect(screen.getByTestId('equipment-stopped-SENSOR-B').getAttribute('title')).toContain(
      '基準（15 分）',
    );
  });

  it('自動取り込みが無効な設備は、停止中を示さない（手動の運用。ダッシュボードの警告も出ない）', async () => {
    renderApp(
      '/settings/ingestion',
      settingsRoutes([equipmentStatus({ lastDataAt: minutesAgo(600), autoIngestEnabled: false })]),
    );

    await screen.findByTestId('equipment-run-ROBOT-01');

    expect(screen.queryByTestId('equipment-stopped-ROBOT-01')).toBeNull();
  });

  it('最終の実行結果: 一部成功も、結果として示す（最後にデータが取れた日時に反映される）', async () => {
    renderApp(
      '/settings/ingestion',
      settingsRoutes([
        equipmentStatus({
          lastResult: 'PARTIAL',
          lastStartedAt: minutesAgo(1),
          lastDataAt: minutesAgo(1),
        }),
      ]),
    );

    expect((await screen.findByTestId('equipment-result-ROBOT-01')).textContent).toBe('一部成功');
    expect(screen.queryByTestId('equipment-stopped-ROBOT-01')).toBeNull();
  });

  it('設備ごとに、「接続設定」のリンクを示す（取り込みの参照の権限があれば常に。リンク先は設備ページの接続設定のダイアログ）', async () => {
    const view = renderApp('/settings/ingestion', baseRoutes());

    const link = await screen.findByRole('link', { name: '収穫ロボット1の接続設定' });
    expect(link.textContent).toBe('接続設定');
    expect(link.getAttribute('href')).toBe('/settings/equipment?connect=ROBOT-1');
    expect(screen.getByTestId('equipment-configure-ROBOT-1')).toBe(link);
    view.unmount();

    // 設備を変更する権限（equipment:manage）がなくても、取り込みの参照の権限があれば示す
    renderApp('/settings/ingestion', baseRoutes(), {
      login: loginWith(['ingestion:read', 'ingestion:run']),
    });
    await screen.findByTestId('equipment-run-ROBOT-1');
    expect(screen.getByRole('link', { name: '収穫ロボット1の接続設定' }).getAttribute('href')).toBe(
      '/settings/equipment?connect=ROBOT-1',
    );
    expect(screen.getByRole('button', { name: '収穫ロボット1を即時取得' })).toBeDefined();
  });

  it('接続は設備ごとに設定する旨を、画面の上に示す（取り込み元の共通の入力欄はない）', async () => {
    renderApp('/settings/ingestion', baseRoutes());
    await screen.findByTestId('source-robot');

    expect(screen.getByTestId('ingestion-connection-lead').textContent).toContain(
      '接続は設備ごとに設定します',
    );
  });
});

describe('SC-11: 取り込みのログ・農業情報基盤連携の画面の構成', () => {
  it('取り込みのログ: 絞り込みと表は、それぞれ別のパネル。表は、データ行をスクロールする枠（ヘッダー固定）に入れる', async () => {
    renderApp(LOGS_PATH, baseRoutes());
    const rows = await screen.findAllByTestId('ingestion-log-row');
    const logs = screen.getByTestId('ingestion-logs');

    const search = within(logs).getByRole('region', { name: '検索' });
    const list = within(logs).getByRole('region', { name: '取り込みのログ' });
    expect(search.classList.contains('panel')).toBe(true);
    expect(list.classList.contains('panel')).toBe(true);
    expect(within(search).getByLabelText('設備')).toBeDefined();
    expect(within(search).queryByTestId('ingestion-log-row')).toBeNull();
    expect(list.contains(rows[0] ?? null)).toBe(true);
    expect(within(list).queryByLabelText('設備')).toBeNull();

    const frame = rows[0]?.closest('.list-table-scroll');
    expect(frame).not.toBeNull();
    expect(list.contains(frame ?? null)).toBe(true);
    // 並べ替えの操作は、ない（日時の降順の固定）
    expect(within(list).queryAllByRole('button', { name: /で並べ替え/ })).toEqual([]);
  });

  it('連携キューの各状態（待機・送信済み・失敗・保留・期限切れ）の名前の横に、説明のヘルプヒントを置く。押すと、説明を開く', async () => {
    renderApp(FEDERATION_PATH, baseRoutes());
    await screen.findByTestId('federation-queue');

    const expected = {
      PENDING: ['待機', 'まだ農業情報基盤へ送っていない項目'],
      SENT: ['送信済み（累計）', '90 日で消えた分も含む、累計'],
      FAILED: ['失敗', '農業情報基盤が受け付けなかった'],
      HELD: ['保留', '接続先が未設定・無効のため送れなかった'],
      EXPIRED: ['期限切れ', '破棄の期限（既定 30 日）を過ぎても送れず、破棄した'],
    } as const;
    for (const [status, [label, help]] of Object.entries(expected)) {
      const item = screen.getByTestId(`queue-${status}`);
      const hint = within(item).getByTestId('help-hint');
      const button = within(hint).getByRole('button', { name: `${label}の説明` });
      fireEvent.click(button);
      expect(within(hint).getByTestId('help-hint-panel').textContent).toContain(help);
      fireEvent.click(button);
    }
  });

  it('農業情報基盤連携: 連携の結果の表は、データ行をスクロールする枠（ヘッダー固定）に入れる', async () => {
    renderApp(FEDERATION_PATH, baseRoutes());

    const rows = await screen.findAllByTestId('federation-log-row');

    const frame = rows[0]?.closest('.list-table-scroll');
    expect(frame).not.toBeNull();
    expect(frame?.classList.contains('table-scroll')).toBe(true);
    expect(frame?.querySelector('thead')).not.toBeNull();
  });
});
