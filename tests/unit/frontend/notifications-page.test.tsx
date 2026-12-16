import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { dashboard, jsonResponse, twoFacilityTree } from '../../support/frontend.ts';
import {
  callsOf,
  errorBody,
  noContent,
  notification,
  renderApp,
  type Routes,
} from '../../support/management-frontend.ts';
import { must } from '../../support/builders.ts';

const FAILURE = notification({
  notificationId: 'n-2' as never,
  kind: 'INGESTION_FAILURE',
  viewpointId: undefined,
  equipmentId: undefined,
  sourceId: 'robot',
  status: undefined,
  message: '【データ取得失敗】ロボットデータ: ファイルサーバーに接続できませんでした',
  readState: 'READ',
});

/** サーバーが通知を読み込んだ時点（一括既読の until に使う）。 */
const AS_OF = '2026-10-09T03:00:00.000Z';

function listOf(items: ReturnType<typeof notification>[], nextCursor: string | null = null) {
  return () => jsonResponse({ items, nextCursor, asOf: AS_OF });
}

/** 一括既読の確認の件数（範囲を指定した未読の件数）。範囲の指定がなければ、ヘッダーの未読数。 */
function unreadCountOf(rangeCount: number, headerCount = 0) {
  return (request: { readonly query: URLSearchParams }) =>
    jsonResponse({ unreadCount: request.query.has('until') ? rangeCount : headerCount });
}

beforeEach(() => {
  window.history.pushState(null, '', '/');
});

describe('通知一覧（UC-05・UC-22。SC-05）', () => {
  it('通知を、日時・種別・観点・対象・ステータス・メッセージ・既読状態で表示する。対象は、設備の名称・取り込み元の名称で示す', async () => {
    renderApp('/notifications', {
      'GET /notifications': listOf([
        notification(),
        FAILURE,
        notification({
          notificationId: 'n-3' as never,
          kind: 'INGESTION_FAILURE',
          viewpointId: undefined,
          equipmentId: undefined,
          sourceId: 'custom-source',
          status: undefined,
        }),
        notification({
          notificationId: 'n-4' as never,
          kind: 'INGESTION_FAILURE',
          viewpointId: undefined,
          equipmentId: undefined,
          sourceId: undefined,
          status: undefined,
        }),
        notification({ notificationId: 'n-5' as never, equipmentId: 'ROBOT-99' as never }),
      ]),
    });

    const rows = await screen.findAllByTestId('notification-row');

    expect(rows).toHaveLength(5);
    expect(rows[0]?.textContent).toContain('状態の悪化');
    expect(rows[0]?.textContent).toContain('環境適応性');
    expect(rows[0]?.textContent).toContain('ハウス1');
    expect(rows[0]?.getAttribute('data-read-state')).toBe('UNREAD');
    expect(rows[1]?.textContent).toContain('データ取得失敗');
    expect(rows[1]?.textContent).toContain('ロボットデータ');
    expect(rows[1]?.getAttribute('data-read-state')).toBe('READ');
    // 未知の取り込み元は、識別子のまま。どちらもなければ「—」。設備が階層にない場合は、設備IDのまま
    expect(rows[2]?.textContent).toContain('custom-source');
    expect(rows[3]?.querySelectorAll('td')[3]?.textContent).toBe('—');
    expect(rows[4]?.textContent).toContain('ROBOT-99');
  });

  it('連携の期限切れの通知は、種別「連携の期限切れ」で表示し、種別の絞り込みにも選べる', async () => {
    renderApp('/notifications', {
      'GET /notifications': listOf([
        notification({
          notificationId: 'n-9' as never,
          kind: 'FEDERATION_EXPIRED',
          viewpointId: undefined,
          equipmentId: undefined,
          sourceId: undefined,
          status: undefined,
          message:
            '【連携の期限切れ】農業情報基盤に 30 日以上送れなかった項目を、破棄しました。連携のログを確認してください',
        }),
      ]),
    });

    const [row] = await screen.findAllByTestId('notification-row');

    expect(row?.textContent).toContain('連携の期限切れ');
    expect(row?.textContent).toContain('連携のログを確認してください');
    const options = [...screen.getByLabelText<HTMLSelectElement>('種別').options].map(
      (option) => option.textContent,
    );
    expect(options).toContain('連携の期限切れ');
  });

  it('対象は、ハウスの名称にする。設備の列に、ロボット・環境センサーの名称を示す（ハウスの通知・設備のない通知は「—」）', async () => {
    renderApp('/notifications', {
      'GET /notifications': listOf([
        notification({ notificationId: 'n-h' as never, equipmentId: 'HOUSE-01' as never }),
        notification({ notificationId: 'n-r' as never, equipmentId: 'ROBOT-01' as never }),
        notification({ notificationId: 'n-s' as never, equipmentId: 'SENSOR-01' as never }),
        FAILURE,
        notification({ notificationId: 'n-x' as never, equipmentId: 'ROBOT-99' as never }),
      ]),
    });

    const rows = await screen.findAllByTestId('notification-row');
    const cells = (index: number) =>
      [...(rows[index]?.querySelectorAll('td') ?? [])].map((cell) => cell.textContent);

    // 8 列目までのうち、対象（4 列目）と設備（5 列目）
    expect([cells(0)[3], cells(0)[4]]).toEqual(['ハウス1', '—']);
    expect([cells(1)[3], cells(1)[4]]).toEqual(['ハウス1', '収穫ロボット1']);
    expect([cells(2)[3], cells(2)[4]]).toEqual(['ハウス1', '環境センサー1']);
    // 取り込み失敗: 対象は、取り込み元の名称。設備はなし
    expect([cells(3)[3], cells(3)[4]]).toEqual(['ロボットデータ', '—']);
    // 設備の一覧にない設備（削除など）: 対象は「—」、設備は設備 ID
    expect([cells(4)[3], cells(4)[4]]).toEqual(['—', 'ROBOT-99']);
  });

  it('親のハウスの名称が分からない設備は、対象に、親のハウスの ID を示す', async () => {
    renderApp('/notifications', {
      'GET /equipment': () =>
        jsonResponse({
          facilities: [
            {
              facility: {
                equipmentId: 'HOUSE-01',
                equipmentType: 'FACILITY',
                name: 'ハウス1',
                isDeleted: false,
                createdAt: '2026-10-01T00:00:00.000Z',
              },
              children: [
                {
                  equipmentId: 'ROBOT-X',
                  equipmentType: 'ROBOT',
                  name: '孤立ロボット',
                  // 親のハウスが、設備の一覧にない（削除など）
                  facilityId: 'HOUSE-GONE',
                  isDeleted: false,
                  createdAt: '2026-10-01T00:00:00.000Z',
                },
              ],
            },
          ],
        }),
      'GET /notifications': listOf([
        notification({
          notificationId: 'n-x' as never,
          equipmentId: 'ROBOT-X' as never,
        }),
      ]),
    });

    const [row] = await screen.findAllByTestId('notification-row');

    const cells = [...(row?.querySelectorAll('td') ?? [])].map((cell) => cell.textContent);
    expect([cells[3], cells[4]]).toEqual(['HOUSE-GONE', '孤立ロボット']);
  });

  it('各セルに、項目名（data-label）を持つ。狭い画面（900px 以下）では、表を通知ごとのカードにして、項目名を表示するため', async () => {
    renderApp('/notifications', { 'GET /notifications': listOf([notification()]) });

    const [row] = await screen.findAllByTestId('notification-row');

    const labels = [...(row?.querySelectorAll('td') ?? [])].map((cell) =>
      cell.getAttribute('data-label'),
    );
    expect(labels).toEqual([
      '日時',
      '種別',
      '観点',
      '対象',
      '設備',
      'ステータス',
      'メッセージ',
      '状態',
    ]);
  });

  it('通知がなければ、その旨を表示する。既読状態が既定（未読）のときは、未読の通知がない旨を表示する', async () => {
    renderApp('/notifications?readState=ALL', { 'GET /notifications': listOf([]) });
    expect(await screen.findByText('通知はありません。')).toBeDefined();
  });

  it('絞り込み中で通知がなければ、「条件に合う通知はありません」', async () => {
    renderApp('/notifications?kind=INGESTION_FAILURE&readState=READ', {
      'GET /notifications': listOf([]),
    });
    expect(await screen.findByText('条件に合う通知はありません。')).toBeDefined();
  });

  it('種別・既読状態の選択は、URL のクエリと、API のクエリに反映される。不正なクエリの値は、無視する', async () => {
    const { calls } = renderApp('/notifications?kind=UNKNOWN&readState=SOMETHING', {
      'GET /notifications': listOf([notification()]),
    });
    await screen.findAllByTestId('notification-row');
    expect(screen.getByLabelText<HTMLSelectElement>('種別').value).toBe('');
    expect(callsOf(calls, 'GET', '/notifications')[0]?.query.get('kind')).toBeNull();
    // 不正な既読状態は、既定（未読）にする
    expect(screen.getByLabelText<HTMLSelectElement>('既読状態').value).toBe('UNREAD');
    expect(callsOf(calls, 'GET', '/notifications')[0]?.query.get('readState')).toBe('UNREAD');

    fireEvent.change(screen.getByLabelText('種別'), { target: { value: 'STATUS_CHANGE' } });
    fireEvent.change(screen.getByLabelText('既読状態'), { target: { value: 'READ' } });

    await waitFor(() => {
      expect(window.location.search).toContain('kind=STATUS_CHANGE');
      expect(window.location.search).toContain('readState=READ');
    });
    await waitFor(() => {
      const last = callsOf(calls, 'GET', '/notifications').at(-1);
      expect(last?.query.get('kind')).toBe('STATUS_CHANGE');
      expect(last?.query.get('readState')).toBe('READ');
    });
    fireEvent.change(screen.getByLabelText('種別'), { target: { value: '' } });
    await waitFor(() => {
      expect(window.location.search).not.toContain('kind=');
    });
  });

  it('個別に既読にすると、既読にする API を呼び、一覧と、ヘッダーの未読の件数を読み直す', async () => {
    let read = false;
    const { calls } = renderApp('/notifications', {
      'GET /notifications': () =>
        jsonResponse({
          items: [notification({ readState: read ? 'READ' : 'UNREAD' })],
          nextCursor: null,
          asOf: AS_OF,
        }),
      'POST /notifications/n-1/read': () => {
        read = true;
        return noContent();
      },
    });
    const button = await screen.findByRole('button', { name: '既読にする' });
    const unreadCallsBefore = callsOf(calls, 'GET', '/notifications/unread-count').length;

    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: '既読にする' })).toBeNull();
    });
    expect(callsOf(calls, 'POST', '/notifications/n-1/read')).toHaveLength(1);
    await waitFor(() => {
      expect(callsOf(calls, 'GET', '/notifications/unread-count').length).toBeGreaterThan(
        unreadCallsBefore,
      );
    });
  });

  it('既読にできなかった場合は、エラーを表示する', async () => {
    renderApp('/notifications', {
      'GET /notifications': listOf([notification()]),
      'POST /notifications/n-1/read': () => errorBody(404, 'NOT_FOUND', '通知が見つかりません。'),
    });

    fireEvent.click(await screen.findByRole('button', { name: '既読にする' }));

    expect((await screen.findByRole('alert')).textContent).toBe('通知が見つかりません。');
  });

  it('絞り込みの範囲を既読にする: 読み込んだ時点までの範囲の未読の件数を確認してから、条件と時点を指定して API を呼ぶ（D-39）', async () => {
    const { calls } = renderApp('/notifications?kind=STATUS_CHANGE&readState=ALL', {
      'GET /notifications': listOf([notification()]),
      'GET /notifications/unread-count': unreadCountOf(2),
      'POST /notifications/read-all': () => jsonResponse({ markedCount: 2 }),
    });
    const button = await screen.findByRole('button', { name: '絞り込みの範囲を既読にする' });

    fireEvent.click(button);

    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/未読の通知 2 件を既読にします/)).toBeDefined();
    const countCall = callsOf(calls, 'GET', '/notifications/unread-count').find((call) =>
      call.query.has('until'),
    );
    expect(countCall?.query.get('kind')).toBe('STATUS_CHANGE');
    expect(countCall?.query.get('until')).toBe(AS_OF);
    // 確認するまでは、既読にしない
    expect(callsOf(calls, 'POST', '/notifications/read-all')).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole('button', { name: '既読にする' }));

    await waitFor(() => {
      expect(callsOf(calls, 'POST', '/notifications/read-all')).toHaveLength(1);
    });
    expect(callsOf(calls, 'POST', '/notifications/read-all')[0]?.body).toEqual({
      kind: 'STATUS_CHANGE',
      until: AS_OF,
    });
    expect((await screen.findByTestId('notifications-notice')).textContent).toContain(
      '2 件の通知を既読にしました',
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('既読状態の絞り込みの範囲も、条件に含めて、既読にする（既定の未読も、範囲に含める）', async () => {
    const { calls } = renderApp('/notifications', {
      'GET /notifications': listOf([notification()]),
      'GET /notifications/unread-count': unreadCountOf(1),
      'POST /notifications/read-all': () => jsonResponse({ markedCount: 1 }),
    });

    fireEvent.click(await screen.findByRole('button', { name: '絞り込みの範囲を既読にする' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '既読にする' }));

    await waitFor(() => {
      expect(callsOf(calls, 'POST', '/notifications/read-all')[0]?.body).toEqual({
        readState: 'UNREAD',
        until: AS_OF,
      });
    });
  });

  it('すべての通知を既読にする: 読み込んだ時点までの未読の件数を確認してから、時点だけを指定して API を呼ぶ。絞り込みがないときは、絞り込みの範囲の操作は選べない', async () => {
    const { calls } = renderApp('/notifications?readState=ALL', {
      'GET /notifications': listOf([notification()]),
      'GET /notifications/unread-count': unreadCountOf(5, 7),
      'POST /notifications/read-all': () => jsonResponse({ markedCount: 5 }),
    });
    await screen.findAllByTestId('notification-row');
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: '絞り込みの範囲を既読にする' })
        .disabled,
    ).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'すべての通知を既読にする' }));

    const dialog = await screen.findByRole('alertdialog');
    // ヘッダーの未読数（7 件）ではなく、読み込んだ時点までの件数（5 件）を示す
    expect(within(dialog).getByText(/未読の通知 5 件を既読にします/)).toBeDefined();
    expect(
      within(dialog).getByText(/読み込んだ時点より後に届いた通知は、既読にしません/),
    ).toBeDefined();
    fireEvent.click(within(dialog).getByRole('button', { name: '既読にする' }));

    await waitFor(() => {
      expect(callsOf(calls, 'POST', '/notifications/read-all')).toHaveLength(1);
    });
    expect(callsOf(calls, 'POST', '/notifications/read-all')[0]?.body).toEqual({ until: AS_OF });
  });

  it('確認で、やめると、既読にしない（API を呼ばない）', async () => {
    const { calls } = renderApp('/notifications', {
      'GET /notifications': listOf([notification()]),
      'GET /notifications/unread-count': unreadCountOf(3),
      'POST /notifications/read-all': () => jsonResponse({ markedCount: 3 }),
    });

    fireEvent.click(await screen.findByRole('button', { name: 'すべての通知を既読にする' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'キャンセル' }));

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect(callsOf(calls, 'POST', '/notifications/read-all')).toHaveLength(0);
    expect(screen.queryByTestId('notifications-notice')).toBeNull();
  });

  it('既読にする未読の通知がない（0 件）ときは、確認せず、その旨を示す（API を呼ばない）', async () => {
    const { calls } = renderApp('/notifications', {
      'GET /notifications': listOf([notification()]),
      'GET /notifications/unread-count': unreadCountOf(0, 4),
      'POST /notifications/read-all': () => jsonResponse({ markedCount: 0 }),
    });

    fireEvent.click(await screen.findByRole('button', { name: 'すべての通知を既読にする' }));

    expect((await screen.findByTestId('notifications-notice')).textContent).toContain(
      '既読にする未読の通知はありません',
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(callsOf(calls, 'POST', '/notifications/read-all')).toHaveLength(0);
  });

  it('既読の通知だけの範囲（既読状態「既読」の絞り込み）は、件数を問い合わせず、既読にする対象がない旨を示す', async () => {
    const { calls } = renderApp('/notifications?readState=READ', {
      'GET /notifications': listOf([FAILURE]),
      'GET /notifications/unread-count': unreadCountOf(9),
      'POST /notifications/read-all': () => jsonResponse({ markedCount: 0 }),
    });
    await screen.findAllByTestId('notification-row');

    fireEvent.click(screen.getByRole('button', { name: '絞り込みの範囲を既読にする' }));

    expect((await screen.findByTestId('notifications-notice')).textContent).toContain(
      '既読にする未読の通知はありません',
    );
    expect(
      callsOf(calls, 'GET', '/notifications/unread-count').filter((call) =>
        call.query.has('until'),
      ),
    ).toHaveLength(0);
    expect(callsOf(calls, 'POST', '/notifications/read-all')).toHaveLength(0);
  });

  it('確認したあとに届いた通知を、既読にしない: 確認の件数を数えた時点（読み込んだ時点）を、そのまま実行に使う', async () => {
    let asOf = AS_OF;
    const { calls } = renderApp('/notifications', {
      'GET /notifications': () => jsonResponse({ items: [notification()], nextCursor: null, asOf }),
      'GET /notifications/unread-count': unreadCountOf(2),
      'POST /notifications/read-all': () => jsonResponse({ markedCount: 2 }),
    });

    fireEvent.click(await screen.findByRole('button', { name: 'すべての通知を既読にする' }));
    const dialog = await screen.findByRole('alertdialog');
    // ダイアログを開いている間に、画面が読み直されて、読み込んだ時点が進んでも、確認した範囲は変わらない
    asOf = '2026-10-09T04:00:00.000Z';
    fireEvent.click(within(dialog).getByRole('button', { name: '既読にする' }));

    await waitFor(() => {
      expect(callsOf(calls, 'POST', '/notifications/read-all')[0]?.body).toEqual({ until: AS_OF });
    });
  });

  it('件数の確認に失敗した場合は、エラーを表示し、確認を開かない', async () => {
    renderApp('/notifications', {
      'GET /notifications': listOf([notification()]),
      'GET /notifications/unread-count': (request) =>
        request.query.has('until')
          ? errorBody(500, 'INTERNAL_ERROR', 'サーバーでエラーが発生しました')
          : jsonResponse({ unreadCount: 0 }),
    });

    fireEvent.click(await screen.findByRole('button', { name: 'すべての通知を既読にする' }));

    expect((await screen.findByRole('alert')).textContent).toBe('サーバーでエラーが発生しました');
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('一括の既読に失敗した場合は、エラーを表示する', async () => {
    renderApp('/notifications', {
      'GET /notifications': listOf([notification()]),
      'GET /notifications/unread-count': unreadCountOf(1),
      'POST /notifications/read-all': () =>
        errorBody(500, 'INTERNAL_ERROR', 'サーバーでエラーが発生しました'),
    });

    fireEvent.click(await screen.findByRole('button', { name: 'すべての通知を既読にする' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '既読にする' }));

    expect((await screen.findByRole('alert')).textContent).toBe('サーバーでエラーが発生しました');
  });

  it('状態の悪化の通知から観点の詳細を開くと、ダッシュボード上のドロワー（/?viewpoint=観点）で開き、未読の通知を既読にする（SC-05-6）', async () => {
    const { calls } = renderApp('/notifications', {
      'GET /notifications': listOf([notification({ equipmentId: 'ROBOT-01' as never })]),
      'POST /notifications/n-1/read': () => noContent(),
    });

    const link = await screen.findByRole('link', { name: '詳細を確認' });
    // 全画面の観点のページ（/viewpoints/…）ではなく、ダッシュボード上のドロワー。視点・期間は指定しない
    expect(link.getAttribute('href')).toBe('/?viewpoint=environmentalAdaptability');
    fireEvent.click(link);

    await waitFor(() => {
      expect(callsOf(calls, 'POST', '/notifications/n-1/read')).toHaveLength(1);
    });
    expect(window.location.pathname).toBe('/');
    expect(window.location.search).toBe('?viewpoint=environmentalAdaptability');
    expect(await screen.findByTestId('viewpoint-drawer')).toBeDefined();
  });

  it('ロボット・センサーの通知は、通知のハウスをダッシュボードの対象にし、観点の詳細は、通知の設備で開く（SC-05-6）', async () => {
    const { calls } = renderApp('/notifications', {
      'GET /equipment': () => jsonResponse(twoFacilityTree()),
      'GET /notifications': listOf([
        notification({
          equipmentId: 'ROBOT-02' as never,
          facilityId: 'HOUSE-02' as never,
          viewpointId: 'harvestAccuracy',
        }),
      ]),
      'GET /dashboard': () => jsonResponse(dashboard()),
    });

    fireEvent.click(await screen.findByRole('link', { name: '詳細を確認' }));

    await waitFor(() => {
      expect(
        callsOf(calls, 'GET', '/dashboard').some(
          (call) => call.query.get('equipmentId') === 'HOUSE-02',
        ),
      ).toBe(true);
    });
    expect(
      callsOf(calls, 'GET', '/viewpoints/harvestAccuracy').some(
        (call) => call.query.get('equipmentId') === 'ROBOT-02',
      ),
    ).toBe(true);
    expect(
      callsOf(calls, 'GET', '/dashboard').every(
        (call) => call.query.get('equipmentId') !== 'HOUSE-01',
      ),
    ).toBe(true);
  });

  it('通知の設備が、通知のハウスの配下にない（移動した）ときは、通知のハウスを対象にする（SC-05-6）', async () => {
    const { calls } = renderApp('/notifications', {
      'GET /equipment': () => jsonResponse(twoFacilityTree()),
      'GET /notifications': listOf([
        // ROBOT-01 は、いまは HOUSE-01 の配下。通知は、作成時の HOUSE-02 のもの
        notification({
          notificationId: 'n-m' as never,
          equipmentId: 'ROBOT-01' as never,
          facilityId: 'HOUSE-02' as never,
        }),
      ]),
      'GET /dashboard': () => jsonResponse(dashboard()),
    });

    fireEvent.click(await screen.findByRole('link', { name: '詳細を確認' }));

    await waitFor(() => {
      expect(
        callsOf(calls, 'GET', '/dashboard').some(
          (call) => call.query.get('equipmentId') === 'HOUSE-02',
        ),
      ).toBe(true);
    });
  });

  it('設備が階層にない通知（削除した設備）も、通知のハウスをダッシュボードの対象にする（SC-05-6）', async () => {
    const { calls } = renderApp('/notifications', {
      'GET /equipment': () => jsonResponse(twoFacilityTree()),
      'GET /notifications': listOf([
        notification({
          notificationId: 'n-d' as never,
          equipmentId: 'ROBOT-99' as never,
          facilityId: 'HOUSE-02' as never,
        }),
      ]),
      'GET /dashboard': () => jsonResponse(dashboard()),
    });

    fireEvent.click(await screen.findByRole('link', { name: '詳細を確認' }));

    await waitFor(() => {
      expect(
        callsOf(calls, 'GET', '/dashboard').some(
          (call) => call.query.get('equipmentId') === 'HOUSE-02',
        ),
      ).toBe(true);
    });
  });

  it('既読の通知から詳細を開いても、既読にする API は呼ばない', async () => {
    const { calls } = renderApp('/notifications', {
      'GET /notifications': listOf([
        notification({ notificationId: 'n-6' as never, readState: 'READ', equipmentId: undefined }),
      ]),
    });

    fireEvent.click(await screen.findByRole('link', { name: '詳細を確認' }));

    await waitFor(() => {
      expect(window.location.search).toBe('?viewpoint=environmentalAdaptability');
    });
    expect(window.location.pathname).toBe('/');
    expect(callsOf(calls, 'POST', '/notifications/n-6/read')).toHaveLength(0);
  });

  it('取り込み失敗の通知からは、取り込みの状況へ移る。既読にできなくても、移動は妨げない', async () => {
    renderApp('/notifications', {
      'GET /notifications': listOf([{ ...FAILURE, readState: 'UNREAD' }]),
      'POST /notifications/n-2/read': () => errorBody(500, 'INTERNAL_ERROR', 'エラー'),
    });

    const link = await screen.findByRole('link', { name: '取り込みの状況を確認' });
    // 観点を持たない通知は、ドロワーではなく、取り込みの状況へ（SC-05-6 で変えない）
    expect(link.getAttribute('href')).toBe('/settings/ingestion');
    fireEvent.click(link);

    await waitFor(() => {
      expect(window.location.pathname).toBe('/settings/ingestion');
    });
  });

  it('ページ分割: 次のページ・前のページへ移動し、カーソルを使う', async () => {
    const { calls } = renderApp('/notifications', {
      'GET /notifications': (request) =>
        request.query.get('cursor') === 'c-2'
          ? jsonResponse({ items: [FAILURE], nextCursor: null, asOf: AS_OF })
          : jsonResponse({ items: [notification()], nextCursor: 'c-2', asOf: AS_OF }),
    });
    await screen.findAllByTestId('notification-row');

    fireEvent.click(screen.getByRole('button', { name: '次へ' }));

    await waitFor(() => {
      expect(screen.getByTestId('pager-page').textContent).toBe('2');
    });
    expect(callsOf(calls, 'GET', '/notifications').at(-1)?.query.get('cursor')).toBe('c-2');
    fireEvent.click(screen.getByRole('button', { name: '前へ' }));
    await waitFor(() => {
      expect(screen.getByTestId('pager-page').textContent).toBe('1');
    });
  });

  it('一覧の取得に失敗した場合は、エラーを表示し、再読み込みできる', async () => {
    let failing = true;
    renderApp('/notifications', {
      'GET /notifications': () =>
        failing
          ? errorBody(500, 'INTERNAL_ERROR', '一覧を取得できません')
          : jsonResponse({ items: [notification()], nextCursor: null, asOf: AS_OF }),
    });
    expect((await screen.findByRole('alert')).textContent).toContain('一覧を取得できません');

    failing = false;
    fireEvent.click(screen.getByRole('button', { name: '再読み込み' }));

    expect(await screen.findAllByTestId('notification-row')).toHaveLength(1);
  });

  it('読み込み中は、その旨を表示する', async () => {
    const routes: Routes = { 'GET /notifications': () => new Promise<Response>(() => undefined) };
    renderApp('/notifications', routes);

    expect(
      (await screen.findAllByRole('status')).some((node) => node.textContent === '読み込み中…'),
    ).toBe(true);
    expect(within(document.body).queryAllByTestId('notification-row')).toHaveLength(0);
  });

  it('既読状態の既定は「未読」: クエリがなければ、未読で絞り込んで取得し、選択も「未読」。「すべて」に戻せる', async () => {
    const { calls } = renderApp('/notifications', {
      'GET /notifications': listOf([]),
    });

    expect(await screen.findByText('未読の通知はありません。')).toBeDefined();
    expect(screen.getByLabelText<HTMLSelectElement>('既読状態').value).toBe('UNREAD');
    expect(callsOf(calls, 'GET', '/notifications')[0]?.query.get('readState')).toBe('UNREAD');
    expect(
      Array.from(screen.getByLabelText<HTMLSelectElement>('既読状態').options).map(
        (option) => option.textContent,
      ),
    ).toEqual(['すべて', '未読', '既読']);

    fireEvent.change(screen.getByLabelText('既読状態'), { target: { value: 'ALL' } });

    await waitFor(() => {
      expect(window.location.search).toContain('readState=ALL');
    });
    await waitFor(() => {
      expect(callsOf(calls, 'GET', '/notifications').at(-1)?.query.get('readState')).toBeNull();
    });
    expect(await screen.findByText('通知はありません。')).toBeDefined();

    fireEvent.change(screen.getByLabelText('既読状態'), { target: { value: 'UNREAD' } });
    await waitFor(() => {
      expect(window.location.search).not.toContain('readState');
    });
  });
  it('取り込みの失敗の通知は、失敗した設備の名称（設備の列）と、そのハウスの名称（対象の列。取り込み元の名称の下）を示す。設備の情報がない通知は、これまでどおり', async () => {
    renderApp('/notifications', {
      'GET /notifications': listOf([
        {
          ...FAILURE,
          notificationId: 'n-f1' as never,
          failedEquipmentIds: ['ROBOT-01' as never, 'SENSOR-01' as never],
          failedEquipmentCount: 2,
        },
        { ...FAILURE, notificationId: 'n-f0' as never },
      ]),
    });

    const rows = await screen.findAllByTestId('notification-row');

    const [withEquipment, without] = rows;
    expect(within(must(withEquipment)).getByTestId('notification-equipment').textContent).toBe(
      '収穫ロボット1、環境センサー1',
    );
    expect(within(must(withEquipment)).getByTestId('notification-houses').textContent).toBe(
      'ハウス1',
    );
    expect(withEquipment?.querySelectorAll('td')[3]?.textContent).toContain('ロボットデータ');
    expect(within(must(without)).getByTestId('notification-equipment').textContent).toBe('—');
    expect(within(must(without)).queryByTestId('notification-houses')).toBeNull();
  });

  it('取り込みの失敗の通知: 設備・ハウスは、先頭の 3 つと「ほか N 件」。設備の一覧にない設備（削除・閲覧範囲外）は、名称も ID も示さず、「ほか N 件」に数える', async () => {
    const ids = ['ROBOT-01', 'SENSOR-01', 'ROBOT-02', 'ROBOT-GONE', 'ROBOT-HIDDEN'];
    renderApp('/notifications', {
      'GET /equipment': () => jsonResponse(twoFacilityTree()),
      'GET /notifications': listOf([
        {
          ...FAILURE,
          failedEquipmentIds: ids as never,
          // 上限を超えた分（保存は先頭の 50 件まで）も、総数に含める
          failedEquipmentCount: 60,
        },
      ]),
    });

    const [row] = await screen.findAllByTestId('notification-row');

    const equipment = within(must(row)).getByTestId('notification-equipment').textContent;
    expect(equipment).toBe('収穫ロボット1、環境センサー1、収穫ロボット2 ほか 57 件');
    expect(equipment).not.toContain('ROBOT-GONE');
    expect(row?.textContent).not.toContain('ROBOT-HIDDEN');
    expect(within(must(row)).getByTestId('notification-houses').textContent).toBe(
      'ハウス1、ハウス2',
    );
  });

  it('取り込みの失敗の通知: 設備がすべて設備の一覧にないときは、設備の情報がない通知と同じ（設備は「—」。ID を示さない）', async () => {
    renderApp('/notifications', {
      'GET /notifications': listOf([
        { ...FAILURE, failedEquipmentIds: ['ROBOT-GONE' as never], failedEquipmentCount: 1 },
      ]),
    });

    const [row] = await screen.findAllByTestId('notification-row');

    expect(within(must(row)).getByTestId('notification-equipment').textContent).toBe('—');
    expect(row?.textContent).not.toContain('ROBOT-GONE');
  });
});
