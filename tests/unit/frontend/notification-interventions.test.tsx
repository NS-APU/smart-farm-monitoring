import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { jsonResponse } from '../../support/frontend.ts';
import {
  READ_ONLY_LOGIN,
  at,
  callsOf,
  confirmDetailsOf,
  errorBody,
  intervention,
  notification,
  renderApp,
  type Routes,
} from '../../support/management-frontend.ts';
import { restoreScrollIntoView, stubScrollIntoView } from '../../support/scroll-into-view.ts';

/** 設備（ハウス）が決まる通知と、設備が決まらない通知（取り込みの失敗）。 */
const WITH_EQUIPMENT = notification({ notificationId: 'n-1' as never });
const INGESTION_FAILURE = notification({
  notificationId: 'n-2' as never,
  kind: 'INGESTION_FAILURE',
  viewpointId: undefined,
  equipmentId: undefined,
  sourceId: 'robot',
  status: undefined,
  message: '【データ取得失敗】ロボットデータ: ファイルサーバーに接続できませんでした',
});
const FEDERATION_EXPIRED = notification({
  notificationId: 'n-3' as never,
  kind: 'FEDERATION_EXPIRED',
  viewpointId: undefined,
  equipmentId: undefined,
  status: undefined,
  message: '【連携の期限切れ】農業情報基盤に 30 日以上送れなかった項目を、破棄しました。',
});

const AS_OF = '2026-10-09T03:00:00.000Z';

function notificationRoutes(items: ReturnType<typeof notification>[] = [WITH_EQUIPMENT]): Routes {
  return {
    'GET /notifications': () => jsonResponse({ items, nextCursor: null, asOf: AS_OF }),
  };
}

/** 記録・修正・削除の結果を反映する、介入のスタブ（通知 n-1 に紐づく記録を持つ）。 */
function interventionStore(initial: ReturnType<typeof intervention>[] = []) {
  const state = { items: [...initial] };
  const routes: Routes = {
    'GET /interventions': () => jsonResponse({ items: state.items, nextCursor: null }),
    'POST /interventions': (request) => {
      const created = intervention({
        interventionId: 'i-new',
        ...(request.body as object),
      });
      state.items = [created, ...state.items];
      return jsonResponse(created, 201);
    },
    'PUT /interventions/i-1': (request) => {
      const updated = intervention({ ...(request.body as object) });
      state.items = state.items.map((item) => (item.interventionId === 'i-1' ? updated : item));
      return jsonResponse(updated);
    },
    'DELETE /interventions/i-1': () => {
      const deleted = at(state.items, 0);
      state.items = state.items.filter((item) => item.interventionId !== 'i-1');
      return jsonResponse({ ...deleted, isDeleted: true });
    },
  };
  return { state, routes };
}

function dialog(): HTMLElement {
  return screen.getByTestId('intervention-dialog');
}

function field(label: string): HTMLElement {
  return within(dialog()).getByLabelText(label, { exact: false });
}

async function openRecordDialog(): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: '介入を記録' }));
  await screen.findByTestId('intervention-dialog');
}

/** 必須の欄を入力する（開始・終了は、基準の時刻より前の日時。種別を選んでから、種別に合う作業内容を選ぶ）。 */
function fillRequired(): void {
  fireEvent.change(field('種別'), { target: { value: 'UNPLANNED' } });
  fireEvent.change(field('開始日時'), { target: { value: '2026-10-09T10:00' } });
  fireEvent.change(field('終了日時'), { target: { value: '2026-10-09T11:30' } });
  fireEvent.change(field('作業内容'), { target: { value: 'ADJUSTMENT' } });
}

beforeEach(() => {
  window.history.pushState(null, '', '/');
  stubScrollIntoView();
});

afterEach(() => {
  restoreScrollIntoView();
});

describe('通知一覧の「介入を記録」の入口（SC-05。UC-25）', () => {
  it('設備が決まる通知の行に、「介入を記録」を出す', async () => {
    renderApp('/notifications', notificationRoutes());

    const row = await screen.findByTestId('notification-row');

    expect(within(row).getByRole('button', { name: '介入を記録' })).toBeTruthy();
  });

  it('設備が決まらない通知（取り込みの失敗・連携の期限切れ）には、入口を出さず、紐づく介入も読み込まない', async () => {
    const { calls } = renderApp(
      '/notifications',
      notificationRoutes([INGESTION_FAILURE, FEDERATION_EXPIRED]),
    );

    const rows = await screen.findAllByTestId('notification-row');

    expect(rows).toHaveLength(2);
    expect(screen.queryByRole('button', { name: '介入を記録' })).toBeNull();
    expect(screen.queryByTestId('notification-interventions')).toBeNull();
    expect(callsOf(calls, 'GET', '/interventions')).toHaveLength(0);
  });

  it('設備の一覧にない設備（削除・閲覧範囲外）の通知には、入口を出さず、紐づく介入も読み込まない', async () => {
    const { calls } = renderApp(
      '/notifications',
      notificationRoutes([notification({ equipmentId: 'ROBOT-99' as never })]),
    );

    await screen.findByTestId('notification-row');

    expect(screen.queryByRole('button', { name: '介入を記録' })).toBeNull();
    expect(screen.queryByTestId('notification-interventions')).toBeNull();
    expect(callsOf(calls, 'GET', '/interventions')).toHaveLength(0);
  });

  it('記録の権限がない利用者には、入口・修正・削除を出さない（紐づく介入は読める）', async () => {
    const { routes } = interventionStore([intervention({ notificationId: 'n-1' as never })]);
    renderApp('/notifications', { ...notificationRoutes(), ...routes }, { login: READ_ONLY_LOGIN });

    await screen.findByTestId('notification-intervention');

    expect(screen.queryByRole('button', { name: '介入を記録' })).toBeNull();
    expect(screen.queryByRole('button', { name: '修正' })).toBeNull();
    expect(screen.queryByRole('button', { name: '削除' })).toBeNull();
  });
});

describe('通知に紐づく介入の表示（SC-05）', () => {
  it('その通知に紐づく介入の件数と、各介入の開始日時・種別・作業内容・経過時間・作業人数を示す', async () => {
    const { calls } = renderApp('/notifications', {
      ...notificationRoutes(),
      'GET /interventions': () =>
        jsonResponse({
          items: [
            intervention({ notificationId: 'n-1' as never }),
            intervention({
              interventionId: 'i-2',
              notificationId: 'n-1' as never,
              kind: 'PLANNED',
              workType: 'CLEANING',
              workerCount: 1,
              startedAt: '2026-10-09T01:00:00.000Z',
              endedAt: '2026-10-09T01:20:00.000Z',
            }),
          ],
          nextCursor: null,
        }),
    });

    const items = await screen.findAllByTestId('notification-intervention');

    expect(screen.getByText('この通知に紐づく介入（2 件）')).toBeTruthy();
    expect(items[0]?.textContent).toContain('2026/10/09 10:00:00');
    expect(items[0]?.textContent).toContain('計画外・異常・注意への調整');
    expect(items[0]?.textContent).toContain('1 時間 30 分');
    expect(items[0]?.textContent).toContain('2 人');
    expect(items[1]?.textContent).toContain('計画的・清掃');
    expect(items[1]?.textContent).toContain('20 分');
    expect(callsOf(calls, 'GET', '/interventions')[0]?.query.get('notificationId')).toBe('n-1');
  });

  it('紐づく介入から、「人の介入」の該当の記録（その通知で絞り込んだ表示）へ移るリンクを示す。紐づく介入がなければ、リンクも出さない', async () => {
    renderApp('/notifications', {
      ...notificationRoutes(),
      'GET /interventions': () =>
        jsonResponse({
          items: [intervention({ notificationId: 'n-1' as never })],
          nextCursor: null,
        }),
    });

    const link = await screen.findByTestId('notification-interventions-open');

    expect(link.textContent).toBe('「人の介入」で見る');
    expect(link.getAttribute('href')).toBe('/interventions?notificationId=n-1');
  });

  it('紐づく介入がなければ、「人の介入」へのリンクを出さない', async () => {
    renderApp('/notifications', notificationRoutes());

    await screen.findByTestId('notification-interventions');

    expect(screen.queryByTestId('notification-interventions-open')).toBeNull();
  });

  it('紐づく介入がなければ、件数の表示は出さない。読み込めなければ、その旨を示し、入口は残す', async () => {
    renderApp('/notifications', {
      ...notificationRoutes(),
      'GET /interventions': () => errorBody(500, 'INTERNAL_ERROR', 'エラー'),
    });

    await screen.findByTestId('notification-interventions-error');

    expect(screen.queryByTestId('notification-interventions-linked')).toBeNull();
    expect(screen.getByRole('button', { name: '介入を記録' })).toBeTruthy();
  });
});

describe('紐づく介入の読み込みの失敗（SC-05）', () => {
  it('読み込みが 404 のときは、「なし」として扱い、エラーにしない', async () => {
    renderApp('/notifications', {
      ...notificationRoutes(),
      'GET /interventions': () => errorBody(404, 'NOT_FOUND', '見つかりません。'),
    });

    await screen.findByRole('button', { name: '介入を記録' });

    expect(screen.queryByTestId('notification-interventions-error')).toBeNull();
    expect(screen.queryByTestId('notification-interventions-linked')).toBeNull();
  });

  it('読み直しが失敗したら、古い一覧を残さず、エラー（alert）と「再読み込み」を示す。再読み込みで、一覧に戻る', async () => {
    let failing = false;
    const store = interventionStore([intervention({ notificationId: 'n-1' as never })]);
    renderApp('/notifications', {
      ...notificationRoutes(),
      ...store.routes,
      'GET /interventions': (request) =>
        failing
          ? errorBody(500, 'INTERNAL_ERROR', 'エラー')
          : store.routes['GET /interventions']?.(request),
    });
    await screen.findByTestId('notification-intervention');
    failing = true;
    await openRecordDialog();
    fillRequired();
    fireEvent.click(within(dialog()).getByRole('button', { name: '記録する' }));

    const error = await screen.findByTestId('notification-interventions-error');

    expect(error.getAttribute('role')).toBe('alert');
    expect(screen.queryByTestId('notification-intervention')).toBeNull();
    failing = false;
    fireEvent.click(within(error).getByRole('button', { name: '再読み込み' }));
    await waitFor(() => {
      expect(screen.getAllByTestId('notification-intervention').length).toBeGreaterThan(0);
    });
    expect(screen.queryByTestId('notification-interventions-error')).toBeNull();
  });
});

describe('介入を記録のダイアログ（SC-17。通知から開く）', () => {
  it('設備と関連する通知が選ばれた状態で開く。設備は固定。開始は空欄、終了はいま、作業人数は 1、種別は未選択', async () => {
    renderApp('/notifications', { ...notificationRoutes(), ...interventionStore().routes });

    await openRecordDialog();

    expect(within(dialog()).getByRole('heading', { name: '介入を記録' })).toBeTruthy();
    expect(within(screen.getByTestId('intervention-equipment')).getByText('ハウス1')).toBeTruthy();
    // 設備は、選択欄ではない（固定）
    expect(within(dialog()).queryByRole('combobox', { name: /設備/ })).toBeNull();
    expect(screen.getByTestId('intervention-notification').textContent).toContain(
      WITH_EQUIPMENT.message,
    );
    expect((field('開始日時') as HTMLInputElement).value).toBe('');
    expect((field('終了日時') as HTMLInputElement).value).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/,
    );
    expect((field('作業人数') as HTMLInputElement).value).toBe('1');
    expect((field('種別') as HTMLSelectElement).value).toBe('');
    expect((field('待ち時間') as HTMLInputElement).value).toBe('');
    // 最初に、フォーカスは、開始日時（必須で、空の入力欄）へ移る
    expect(document.activeElement).toBe(field('開始日時'));
  });

  it('1 回の作業を複数の通知に分けて記録すると、人時が二重に数えられる注意を示す', async () => {
    renderApp('/notifications', { ...notificationRoutes(), ...interventionStore().routes });

    await openRecordDialog();

    expect(screen.getByTestId('intervention-double-count-notice').textContent).toContain(
      '人時が二重に数えられます',
    );
  });

  it('種別を変えると、作業内容の選択肢が、種別に合うものに変わる。合わなくなった作業内容は、空に戻る', async () => {
    renderApp('/notifications', { ...notificationRoutes(), ...interventionStore().routes });
    await openRecordDialog();
    const workType = field('作業内容') as HTMLSelectElement;
    const labels = () => [...workType.options].map((option) => option.textContent);

    // 種別が未選択の間は、作業内容を選べない
    expect(workType.disabled).toBe(true);
    fireEvent.change(field('種別'), { target: { value: 'UNPLANNED' } });

    expect(labels()).toEqual([
      '選択してください',
      '故障の復旧',
      '異常・注意への調整',
      '誤動作の確認・リセット',
      'その他',
    ]);
    fireEvent.change(workType, { target: { value: 'FAILURE_RECOVERY' } });
    fireEvent.change(field('種別'), { target: { value: 'PLANNED' } });

    expect(labels()).toEqual([
      '選択してください',
      '点検',
      '清掃',
      '部品の交換',
      '設定・ソフトの更新',
      '調整・校正',
      'その他',
    ]);
    expect(workType.value).toBe('');
  });

  it('開始・終了の日時を入力すると、経過時間を入力欄の近くに示す', async () => {
    renderApp('/notifications', { ...notificationRoutes(), ...interventionStore().routes });
    await openRecordDialog();

    fireEvent.change(field('開始日時'), { target: { value: '2026-10-09T10:00' } });
    fireEvent.change(field('終了日時'), { target: { value: '2026-10-09T11:30' } });

    expect(within(dialog()).getByText('経過時間: 1 時間 30 分')).toBeTruthy();
  });

  it('必須の欄が空のまま記録すると、項目ごとにエラーを示し、API を呼ばず、最初のエラーの項目へフォーカスを移す', async () => {
    const { calls } = renderApp('/notifications', {
      ...notificationRoutes(),
      ...interventionStore().routes,
    });
    await openRecordDialog();

    fireEvent.click(within(dialog()).getByRole('button', { name: '記録する' }));

    const startedAt = within(dialog()).getByLabelText('開始日時', { exact: false });
    await waitFor(() => {
      expect(document.activeElement).toBe(startedAt);
    });
    expect(
      within(dialog()).getByText('開始日時を入力してください。', { selector: '.field-error' }),
    ).toBeTruthy();
    expect(
      within(dialog()).getByText('種別を選択してください。', { selector: '.field-error' }),
    ).toBeTruthy();
    expect(
      within(dialog()).getByText('作業内容を選択してください。', { selector: '.field-error' }),
    ).toBeTruthy();
    expect(within(dialog()).getByRole('alert').textContent).toContain(
      '入力内容に誤りがあります（3件）。',
    );
    expect(callsOf(calls, 'POST', '/interventions')).toHaveLength(0);
  });

  it('作業人数・待ち時間・日時の前後の誤りを、共通の検証で、項目ごとに示す', async () => {
    const { calls } = renderApp('/notifications', {
      ...notificationRoutes(),
      ...interventionStore().routes,
    });
    await openRecordDialog();
    fillRequired();
    fireEvent.change(field('終了日時'), { target: { value: '2026-10-09T09:00' } });
    fireEvent.change(field('作業人数'), { target: { value: '101' } });
    fireEvent.change(field('待ち時間'), { target: { value: '-5' } });

    fireEvent.click(within(dialog()).getByRole('button', { name: '記録する' }));

    expect(
      await within(dialog()).findByText('終了日時は、開始日時より後にしてください。', {
        selector: '.field-error',
      }),
    ).toBeTruthy();
    expect(within(dialog()).getByText('作業人数は 100 以下で指定してください。')).toBeTruthy();
    expect(within(dialog()).getByText('待ち時間は 0 以上で指定してください。')).toBeTruthy();
    expect(callsOf(calls, 'POST', '/interventions')).toHaveLength(0);
  });

  it('記録すると、設備・通知を指定して保存し、ダイアログを閉じ、結果を示し、紐づく介入を読み直す。通知は、既読にしない', async () => {
    const store = interventionStore();
    const { calls } = renderApp('/notifications', { ...notificationRoutes(), ...store.routes });
    await openRecordDialog();
    fillRequired();
    fireEvent.change(field('作業人数'), { target: { value: '3' } });
    fireEvent.change(field('待ち時間'), { target: { value: '15' } });
    fireEvent.change(field('メモ'), { target: { value: 'ケーブルを交換した' } });

    fireEvent.click(within(dialog()).getByRole('button', { name: '記録する' }));

    await screen.findByTestId('interventions-notice');
    expect(screen.getByTestId('interventions-notice').textContent).toContain(
      '介入を記録しました。',
    );
    expect(screen.queryByTestId('intervention-dialog')).toBeNull();
    expect(callsOf(calls, 'POST', '/interventions')[0]?.body).toEqual({
      equipmentId: 'HOUSE-01',
      startedAt: '2026-10-09T01:00:00.000Z',
      endedAt: '2026-10-09T02:30:00.000Z',
      kind: 'UNPLANNED',
      workType: 'ADJUSTMENT',
      workerCount: 3,
      waitMinutes: 15,
      notificationId: 'n-1',
      note: 'ケーブルを交換した',
    });
    // 紐づく介入を読み直して、件数を示す
    await screen.findByText('この通知に紐づく介入（1 件）');
    expect(callsOf(calls, 'POST', '/notifications/n-1/read')).toHaveLength(0);
    expect(screen.getByTestId('notification-row').getAttribute('data-read-state')).toBe('UNREAD');
  });

  it('待ち時間が空欄なら、本文に含めない（「不明」）', async () => {
    const { calls } = renderApp('/notifications', {
      ...notificationRoutes(),
      ...interventionStore().routes,
    });
    await openRecordDialog();
    fillRequired();

    fireEvent.click(within(dialog()).getByRole('button', { name: '記録する' }));

    await screen.findByTestId('interventions-notice');
    expect(callsOf(calls, 'POST', '/interventions')[0]?.body).not.toHaveProperty('waitMinutes');
  });

  it('API が項目ごとのエラーを返したら、その項目に示す。ダイアログは開いたまま', async () => {
    renderApp('/notifications', {
      ...notificationRoutes(),
      ...interventionStore().routes,
      'POST /interventions': () =>
        errorBody(400, 'VALIDATION_ERROR', '入力内容に誤りがあります。', [
          { name: 'equipmentId', message: '通知の設備と同じ設備を指定してください。' },
        ]),
    });
    await openRecordDialog();
    fillRequired();

    fireEvent.click(within(dialog()).getByRole('button', { name: '記録する' }));

    expect(
      await within(dialog()).findByText('通知の設備と同じ設備を指定してください。'),
    ).toBeTruthy();
    expect(screen.getByTestId('intervention-dialog')).toBeTruthy();
  });

  it('キャンセルで閉じる（保存しない）。閉じたら、開いたボタンへフォーカスを戻す', async () => {
    const { calls } = renderApp('/notifications', {
      ...notificationRoutes(),
      ...interventionStore().routes,
    });
    const opener = await screen.findByRole('button', { name: '介入を記録' });
    opener.focus();
    fireEvent.click(opener);
    await screen.findByTestId('intervention-dialog');

    fireEvent.click(within(dialog()).getByRole('button', { name: 'キャンセル' }));

    expect(screen.queryByTestId('intervention-dialog')).toBeNull();
    expect(callsOf(calls, 'POST', '/interventions')).toHaveLength(0);
    expect(document.activeElement).toBe(opener);
  });
});

describe('介入記録の修正・削除（SC-05 の通知の行から）', () => {
  const linked = () => intervention({ notificationId: 'n-1' as never, note: '調整した' });

  it('修正: 記録の内容を入力欄に示し、保存すると、更新して、紐づく介入を読み直す', async () => {
    const store = interventionStore([linked()]);
    const { calls } = renderApp('/notifications', { ...notificationRoutes(), ...store.routes });
    fireEvent.click(await screen.findByRole('button', { name: '修正' }));
    await screen.findByTestId('intervention-dialog');

    expect(within(dialog()).getByRole('heading', { name: '介入記録の修正' })).toBeTruthy();
    expect((field('開始日時') as HTMLInputElement).value).toBe('2026-10-09T10:00');
    expect((field('終了日時') as HTMLInputElement).value).toBe('2026-10-09T11:30');
    expect((field('作業人数') as HTMLInputElement).value).toBe('2');
    expect((field('メモ') as HTMLTextAreaElement).value).toBe('調整した');
    fireEvent.change(field('作業人数'), { target: { value: '3' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: '保存' }));

    await screen.findByText('介入記録を修正しました。');
    expect(callsOf(calls, 'PUT', '/interventions/i-1')[0]?.body).toMatchObject({
      equipmentId: 'HOUSE-01',
      workerCount: 3,
      notificationId: 'n-1',
      note: '調整した',
    });
    await waitFor(() => {
      expect(screen.getByTestId('notification-intervention').textContent).toContain('3 人');
    });
  });

  it('修正で、日時を変えなければ、元の開始・終了の日時（秒以下を含む）のまま送る。変えたら、入力の値にする', async () => {
    const store = interventionStore([
      intervention({
        notificationId: 'n-1' as never,
        startedAt: '2026-10-09T01:00:30.500Z',
        endedAt: '2026-10-09T02:30:45.250Z',
      }),
    ]);
    const { calls } = renderApp('/notifications', { ...notificationRoutes(), ...store.routes });
    fireEvent.click(await screen.findByRole('button', { name: '修正' }));
    await screen.findByTestId('intervention-dialog');

    fireEvent.change(field('終了日時'), { target: { value: '2026-10-09T11:45' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: '保存' }));

    await screen.findByText('介入記録を修正しました。');
    expect(callsOf(calls, 'PUT', '/interventions/i-1')[0]?.body).toMatchObject({
      startedAt: '2026-10-09T01:00:30.500Z',
      endedAt: '2026-10-09T02:45:00.000Z',
    });
  });

  it('修正で、記録の設備が設備の一覧にないとき、設備の選択欄に、その設備の ID を示す（空欄に見せない）', async () => {
    const store = interventionStore([
      intervention({ equipmentId: 'ROBOT-99' as never, notificationId: 'n-1' as never }),
    ]);
    renderApp('/notifications', { ...notificationRoutes(), ...store.routes });
    fireEvent.click(await screen.findByRole('button', { name: '修正' }));
    await screen.findByTestId('intervention-dialog');

    fireEvent.change(field('関連する通知'), { target: { value: '' } });

    expect((field('設備') as HTMLSelectElement).value).toBe('ROBOT-99');
    expect(within(dialog()).getByRole('option', { name: 'ROBOT-99' })).toBeTruthy();
  });

  it('関連する通知の選択欄は、ヒントと関連づける（aria-describedby）', async () => {
    const store = interventionStore([intervention({ notificationId: 'n-1' as never })]);
    renderApp('/notifications', { ...notificationRoutes(), ...store.routes });
    fireEvent.click(await screen.findByRole('button', { name: '修正' }));
    await screen.findByTestId('intervention-dialog');

    const select = field('関連する通知');
    const hint = document.getElementById(select.getAttribute('aria-describedby') ?? '');

    expect(hint?.textContent).toContain('通知の状態（未読・既読）は変わりません');
  });

  it('削除が 404（他の人が先に削除）で失敗したら、その通知の紐づく介入を読み直す', async () => {
    const store = interventionStore([intervention({ notificationId: 'n-1' as never })]);
    const { calls } = renderApp('/notifications', {
      ...notificationRoutes(),
      ...store.routes,
      'DELETE /interventions/i-1': () => {
        store.state.items = [];
        return errorBody(404, 'NOT_FOUND', '介入記録が見つかりません。');
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: '削除' }));
    const confirm = await screen.findByTestId('confirm-dialog');

    fireEvent.click(within(confirm).getByRole('button', { name: '削除' }));

    await waitFor(() => {
      expect(screen.queryByTestId('notification-intervention')).toBeNull();
    });
    expect(callsOf(calls, 'GET', '/interventions').length).toBeGreaterThanOrEqual(2);
  });

  it('修正で、関連する通知を「紐づけなし」にして、解除できる。解除すると、設備を選び直せ、本文に通知を含めない', async () => {
    const store = interventionStore([linked()]);
    const { calls } = renderApp('/notifications', { ...notificationRoutes(), ...store.routes });
    fireEvent.click(await screen.findByRole('button', { name: '修正' }));
    await screen.findByTestId('intervention-dialog');
    expect(within(dialog()).queryByRole('combobox', { name: /設備/ })).toBeNull();

    fireEvent.change(field('関連する通知'), { target: { value: '' } });

    const equipment = field('設備') as HTMLSelectElement;
    expect(equipment.value).toBe('HOUSE-01');
    fireEvent.change(equipment, { target: { value: 'ROBOT-01' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: '保存' }));

    await screen.findByText('介入記録を修正しました。');
    const body = callsOf(calls, 'PUT', '/interventions/i-1')[0]?.body;
    expect(body).toMatchObject({ equipmentId: 'ROBOT-01' });
    expect(body).not.toHaveProperty('notificationId');
  });

  it('削除: 確認で、設備・開始日時・種別・作業内容を示す。キャンセルすれば、削除しない', async () => {
    const store = interventionStore([linked()]);
    const { calls } = renderApp('/notifications', { ...notificationRoutes(), ...store.routes });
    fireEvent.click(await screen.findByRole('button', { name: '削除' }));

    const confirm = await screen.findByTestId('confirm-dialog');
    expect(confirmDetailsOf(confirm)).toEqual({
      設備: 'ハウス1',
      開始日時: '2026/10/09 10:00:00',
      種別: '計画外',
      作業内容: '異常・注意への調整',
    });
    fireEvent.click(within(confirm).getByRole('button', { name: 'キャンセル' }));

    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
    expect(callsOf(calls, 'DELETE', '/interventions/i-1')).toHaveLength(0);
  });

  it('削除: 確認すると、削除して、結果を示し、紐づく介入を読み直す（一覧から消える）', async () => {
    const store = interventionStore([linked()]);
    const { calls } = renderApp('/notifications', { ...notificationRoutes(), ...store.routes });
    fireEvent.click(await screen.findByRole('button', { name: '削除' }));
    const confirm = await screen.findByTestId('confirm-dialog');

    fireEvent.click(within(confirm).getByRole('button', { name: '削除' }));

    await screen.findByText('介入記録を削除しました。');
    expect(callsOf(calls, 'DELETE', '/interventions/i-1')).toHaveLength(1);
    await waitFor(() => {
      expect(screen.queryByTestId('notification-intervention')).toBeNull();
    });
  });

  it('削除に失敗したら、確認を閉じて、エラーを示す', async () => {
    const store = interventionStore([linked()]);
    renderApp('/notifications', {
      ...notificationRoutes(),
      ...store.routes,
      'DELETE /interventions/i-1': () => errorBody(404, 'NOT_FOUND', '介入記録が見つかりません。'),
    });
    fireEvent.click(await screen.findByRole('button', { name: '削除' }));
    const confirm = await screen.findByTestId('confirm-dialog');

    fireEvent.click(within(confirm).getByRole('button', { name: '削除' }));

    expect(await screen.findByText('介入記録が見つかりません。')).toBeTruthy();
    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
  });
});

describe('介入を記録のダイアログの配置（SC-17）', () => {
  it('待ち時間のヘルプに、待ち時間の意味・「不明」の扱い・作業時間の定義（経過時間 − 待ち時間）を示す', async () => {
    renderApp('/notifications', { ...notificationRoutes(), ...interventionStore().routes });
    await openRecordDialog();

    fireEvent.click(within(dialog()).getByRole('button', { name: '待ち時間（分）の説明' }));

    const help = within(dialog()).getByText(/作業をしていなかった時間/);
    expect(help.textContent).toContain('未入力は「不明」として、作業時間の集計に含めません。');
    expect(help.textContent).toContain('「経過時間（終了日時 − 開始日時）− 待ち時間」で求めます。');
  });

  it('項目は 1 項目 1 行に並べ、開始日時と終了日時は、「作業日時（日本時間）」の 1 行に、開始、終了の順で入れる。経過時間は、その行の下に示す', async () => {
    renderApp('/notifications', { ...notificationRoutes(), ...interventionStore().routes });
    await openRecordDialog();

    expect(dialog().querySelector('.form-grid')).toBeNull();
    const period = within(dialog()).getByRole('group', { name: /作業日時（日本時間）/ });
    const start = within(period).getByLabelText('開始日時', { exact: false });
    const end = within(period).getByLabelText('終了日時', { exact: false });
    expect(start).toBe(field('開始日時'));
    expect(end).toBe(field('終了日時'));
    expect(start.compareDocumentPosition(end) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      within(period).getByText('開始・終了の日時を入力すると、経過時間を示します。'),
    ).toBeTruthy();
  });
});

describe('修正での、関連する通知の付け替え（SC-17）', () => {
  const linked = () => intervention({ notificationId: 'n-1' as never, note: '調整した' });
  const NEWER = notification({
    notificationId: 'n-5' as never,
    viewpointId: 'safety',
    createdAt: '2026-10-09T03:00:00.000Z',
  });
  const OTHER_EQUIPMENT = notification({
    notificationId: 'n-6' as never,
    equipmentId: 'ROBOT-01' as never,
    createdAt: '2026-10-09T03:30:00.000Z',
  });

  /** 通知の一覧のスタブ: 設備（equipmentId）で絞って、新しい順に返す。 */
  function filteredNotificationRoutes(): Routes {
    return {
      'GET /notifications': (request) => {
        const equipmentId = request.query.get('equipmentId');
        // 設備の指定がない読み込み（通知一覧の画面）は、介入の入口を 1 件にするため、通知 1 件だけ
        const items =
          equipmentId === null
            ? [WITH_EQUIPMENT]
            : [OTHER_EQUIPMENT, NEWER, WITH_EQUIPMENT].filter(
                (item) => item.equipmentId === equipmentId,
              );
        return jsonResponse({ items, nextCursor: null, asOf: AS_OF });
      },
    };
  }

  /** 設備で絞った通知の読み込みだけを失敗させる（通知一覧の画面の読み込みは、成功させる）。 */
  function failingOptionsRoutes(): Routes {
    return {
      'GET /notifications': (request) =>
        request.query.has('equipmentId')
          ? errorBody(500, 'INTERNAL_ERROR', '読み込めません')
          : jsonResponse({ items: [WITH_EQUIPMENT], nextCursor: null, asOf: AS_OF }),
    };
  }

  async function openEditDialog(): Promise<void> {
    fireEvent.click(await screen.findByRole('button', { name: '修正' }));
    await screen.findByTestId('intervention-dialog');
  }

  it('同じ設備の通知（新しい順）を選択肢にし、紐づけなしと並べる。ダイアログを開いたときに、設備を指定して読み込む', async () => {
    const store = interventionStore([linked()]);
    const { calls } = renderApp('/notifications', {
      ...filteredNotificationRoutes(),
      ...store.routes,
    });
    await openEditDialog();

    await waitFor(() => {
      expect(within(field('関連する通知')).getAllByRole('option')).toHaveLength(3);
    });
    const labels = within(field('関連する通知'))
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(labels).toEqual([
      '紐づけなし',
      '2026/10/09 12:00:00 ／ 状態の悪化（安全性）',
      '2026/10/09 11:00:00 ／ 状態の悪化（環境適応性）',
    ]);
    expect((field('関連する通知') as HTMLSelectElement).value).toBe('n-1');
    const listCall = callsOf(calls, 'GET', '/notifications').find((call) =>
      call.query.has('equipmentId'),
    );
    expect(listCall?.query.get('equipmentId')).toBe('HOUSE-01');
    expect(listCall?.query.get('limit')).toBe('50');
  });

  it('別の通知を選んで保存すると、その通知へ付け替える。設備は通知の設備に固定される', async () => {
    const store = interventionStore([linked()]);
    const { calls } = renderApp('/notifications', {
      ...filteredNotificationRoutes(),
      ...store.routes,
    });
    await openEditDialog();
    await waitFor(() => {
      expect(within(field('関連する通知')).queryByRole('option', { name: /安全性/ })).toBeTruthy();
    });

    fireEvent.change(field('関連する通知'), { target: { value: 'n-5' } });

    expect(within(dialog()).queryByRole('combobox', { name: /設備/ })).toBeNull();
    fireEvent.click(within(dialog()).getByRole('button', { name: '保存' }));
    await screen.findByText('介入記録を修正しました。');
    expect(callsOf(calls, 'PUT', '/interventions/i-1')[0]?.body).toMatchObject({
      equipmentId: 'HOUSE-01',
      notificationId: 'n-5',
    });
  });

  it('「紐づけなし」で設備を選び直すと、その設備の通知を読み直す。その設備の通知へ付け替えると、設備は通知の設備になる', async () => {
    const store = interventionStore([linked()]);
    const { calls } = renderApp('/notifications', {
      ...filteredNotificationRoutes(),
      ...store.routes,
    });
    await openEditDialog();
    fireEvent.change(field('関連する通知'), { target: { value: '' } });

    fireEvent.change(field('設備'), { target: { value: 'ROBOT-01' } });

    await waitFor(() => {
      expect(
        callsOf(calls, 'GET', '/notifications').some(
          (call) => call.query.get('equipmentId') === 'ROBOT-01',
        ),
      ).toBe(true);
    });
    await waitFor(() => {
      expect(
        within(field('関連する通知')).queryByRole('option', { name: /環境適応性/ }),
      ).toBeTruthy();
    });
    fireEvent.change(field('関連する通知'), { target: { value: 'n-6' } });
    expect(within(dialog()).queryByRole('combobox', { name: /設備/ })).toBeNull();
    fireEvent.click(within(dialog()).getByRole('button', { name: '保存' }));
    await screen.findByText('介入記録を修正しました。');
    expect(callsOf(calls, 'PUT', '/interventions/i-1')[0]?.body).toMatchObject({
      equipmentId: 'ROBOT-01',
      notificationId: 'n-6',
    });
  });

  it('通知の読み込みに失敗したら、エラーを示す。現在の紐づけを保ったまま、保存できる', async () => {
    const store = interventionStore([linked()]);
    const { calls } = renderApp('/notifications', {
      ...store.routes,
      ...failingOptionsRoutes(),
    });
    await openEditDialog();

    expect((await screen.findByTestId('intervention-notification-error')).textContent).toContain(
      '同じ設備の通知を読み込めませんでした。',
    );
    expect((field('関連する通知') as HTMLSelectElement).value).toBe('n-1');
    fireEvent.click(within(dialog()).getByRole('button', { name: '保存' }));

    await screen.findByText('介入記録を修正しました。');
    expect(callsOf(calls, 'PUT', '/interventions/i-1')[0]?.body).toMatchObject({
      notificationId: 'n-1',
    });
  });

  it('通知の読み込みに失敗しても、「紐づけなし」にして保存できる', async () => {
    const store = interventionStore([linked()]);
    const { calls } = renderApp('/notifications', {
      ...store.routes,
      ...failingOptionsRoutes(),
    });
    await openEditDialog();
    await screen.findByTestId('intervention-notification-error');

    fireEvent.change(field('関連する通知'), { target: { value: '' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: '保存' }));

    await screen.findByText('介入記録を修正しました。');
    expect(callsOf(calls, 'PUT', '/interventions/i-1')[0]?.body).not.toHaveProperty(
      'notificationId',
    );
  });

  it('現在の通知が、読み込んだ 1 ページ分にないときも、選択肢に残る（古い通知を、付け替えで失わない）', async () => {
    const store = interventionStore([linked()]);
    renderApp('/notifications', {
      ...store.routes,
      'GET /notifications': (request) =>
        request.query.has('equipmentId')
          ? jsonResponse({ items: [NEWER], nextCursor: 'next', asOf: AS_OF })
          : jsonResponse({ items: [WITH_EQUIPMENT], nextCursor: null, asOf: AS_OF }),
    });
    await openEditDialog();
    await waitFor(() => {
      expect(within(field('関連する通知')).queryByRole('option', { name: /安全性/ })).toBeTruthy();
    });

    expect((field('関連する通知') as HTMLSelectElement).value).toBe('n-1');
    expect(within(field('関連する通知')).getAllByRole('option')).toHaveLength(3);
  });

  it('「紐づけなし」にして設備を未選択に戻すと、読み込み中ではなく、設備を選ぶ案内を示す（通知は読み込まない）', async () => {
    const store = interventionStore([linked()]);
    const { calls } = renderApp('/notifications', {
      ...filteredNotificationRoutes(),
      ...store.routes,
    });
    await openEditDialog();
    await waitFor(() => {
      expect(within(field('関連する通知')).getAllByRole('option')).toHaveLength(3);
    });
    const before = callsOf(calls, 'GET', '/notifications').length;
    fireEvent.change(field('関連する通知'), { target: { value: '' } });

    fireEvent.change(field('設備'), { target: { value: '' } });

    const hint = document.getElementById(
      field('関連する通知').getAttribute('aria-describedby') ?? '',
    );
    expect(hint?.textContent).toContain('設備を選ぶと、通知を選べます。');
    expect(hint?.textContent).not.toContain('読み込み中');
    expect(callsOf(calls, 'GET', '/notifications')).toHaveLength(before);
  });

  it('続きがあるときだけ「50 件まで」の注記を示す。ちょうど 50 件で続きがなければ、示さない', async () => {
    const fifty = Array.from({ length: 50 }, (_, index) =>
      notification({
        notificationId: `m-${String(index)}` as never,
        createdAt: `2026-10-09T02:${String(index).padStart(2, '0')}:00.000Z`,
      }),
    );
    const routesWith = (nextCursor: string | null): Routes => ({
      'GET /notifications': (request) =>
        request.query.has('equipmentId')
          ? jsonResponse({ items: fifty, nextCursor, asOf: AS_OF })
          : jsonResponse({ items: [WITH_EQUIPMENT], nextCursor: null, asOf: AS_OF }),
    });
    const hintText = () =>
      document.getElementById(field('関連する通知').getAttribute('aria-describedby') ?? '')
        ?.textContent ?? '';
    const store = interventionStore([linked()]);
    const first = renderApp('/notifications', { ...routesWith('next'), ...store.routes });
    await openEditDialog();
    await waitFor(() => {
      expect(hintText()).toContain('50 件まで');
    });
    first.unmount();
    cleanup();

    renderApp('/notifications', { ...routesWith(null), ...interventionStore([linked()]).routes });
    await openEditDialog();
    await waitFor(() => {
      expect(within(field('関連する通知')).getAllByRole('option').length).toBeGreaterThan(50);
    });
    expect(hintText()).not.toContain('50 件まで');
  });

  it('読み込みの失敗の文言を、選択欄の aria-describedby に結ぶ。ヒントの文は、空白で区切る', async () => {
    const store = interventionStore([linked()]);
    renderApp('/notifications', { ...store.routes, ...failingOptionsRoutes() });
    await openEditDialog();

    const error = await screen.findByTestId('intervention-notification-error');

    expect(field('関連する通知').getAttribute('aria-describedby')).toContain(error.id);
  });

  it('新規の記録（通知から開く）は、通知を固定したまま（選択欄を出さず、設備で絞った通知の一覧も読み込まない）', async () => {
    const store = interventionStore();
    const { calls } = renderApp('/notifications', {
      ...filteredNotificationRoutes(),
      ...store.routes,
    });
    await openRecordDialog();

    expect(within(dialog()).queryByRole('combobox', { name: /関連する通知/ })).toBeNull();
    expect(
      callsOf(calls, 'GET', '/notifications').some((call) => call.query.has('equipmentId')),
    ).toBe(false);
  });
});
