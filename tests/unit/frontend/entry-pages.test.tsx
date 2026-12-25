import { readFileSync } from 'node:fs';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { satisfactionItemKey } from '../../../src/shared/constants/items.ts';
import { SATISFACTION_TARGET_VIEWPOINT_IDS } from '../../../src/shared/constants/viewpoints.ts';
import { toEquipmentId } from '../../../src/shared/schemas/common.ts';
import { jsonResponse, twoFacilityTree } from '../../support/frontend.ts';
import {
  READ_ONLY_LOGIN,
  at,
  callsOf,
  confirmDetailsOf,
  confirmNotesOf,
  errorBody,
  loginWith,
  manualEntry,
  renderApp,
  type Routes,
} from '../../support/management-frontend.ts';
import { expectCardLabels } from '../../support/card-table.ts';
import { restoreScrollIntoView, stubScrollIntoView } from '../../support/scroll-into-view.ts';

const SAVED = {
  entry: manualEntry(),
  viewpointStatuses: [
    // 耐久性は、短期の評価を持たない（「現在」なし。「期間の評価」だけ）。メンテナンス性は、短期を持つ
    {
      viewpointId: 'durability',
      name: '耐久性',
      status: 'CAUTION',
      current: null,
      period: 'CAUTION',
    },
    {
      viewpointId: 'maintainability',
      name: 'メンテナンス性',
      status: 'CAUTION',
      current: 'CAUTION',
      period: 'NORMAL',
    },
  ],
};

function entryForm(): HTMLElement {
  const form = document.querySelector<HTMLElement>('form.entry-form');
  if (form === null) {
    throw new Error('入力のフォームがありません');
  }
  return form;
}

function field(label: string): HTMLElement {
  return within(entryForm()).getByLabelText(label, { exact: false });
}

/** 満足度の観点のスター（ラジオ）のグループ。名前は、観点の名前（例: 収穫精度）。 */
function starGroup(container: HTMLElement, label: string): HTMLElement {
  return within(container).getByRole('radiogroup', { name: label });
}

function starRadio(container: HTMLElement, label: string, stars: number): HTMLInputElement {
  return within(starGroup(container, label)).getByRole<HTMLInputElement>('radio', {
    name: `${String(stars)}スター`,
  });
}

function pickStars(container: HTMLElement, label: string, stars: number): void {
  fireEvent.click(starRadio(container, label, stars));
}

/** 満足度の観点の入力欄の名前（観点の名前だけ）。 */
const SATISFACTION_LABELS = [
  '収穫精度',
  '収穫速度',
  '環境適応性',
  '操作性',
  'メンテナンス性',
  'コスト効率',
  '安全性',
  'データ活用度合い',
  '耐久性',
];

afterEach(() => {
  restoreScrollIntoView();
});

beforeEach(() => {
  window.localStorage.clear();
  window.history.pushState(null, '', '/');
});

/** 削除の応答（200。保存と同じ形。entry は、削除済みの入力）。 */
const DELETED = { ...SAVED, entry: manualEntry({ isDeleted: true }) };

/** SC-07 の修正・削除の結果の、見出し（「修正しました」「削除しました」）。 */
function resultTitle(): string {
  return within(screen.getByTestId('entries-notice')).getByRole('heading').textContent;
}

describe('データ入力（UC-06。SC-06）', () => {
  it('権限（manual-entry:write）がなければ、入力できない旨を示し、フォームを表示しない', async () => {
    renderApp('/data-entry', {}, { login: READ_ONLY_LOGIN });
    expect((await screen.findByTestId('permission-notice')).textContent).toBe(
      'この操作を行う権限がありません。',
    );
    expect(document.querySelector('form.entry-form')).toBeNull();
  });

  it('画面上部に、ほかの画面へのリンク（入力済みのデータ一覧）を置かない。見出しの行は、見出しだけ', async () => {
    renderApp('/data-entry');
    await screen.findByRole('button', { name: '保存する' });

    const head = document.querySelector<HTMLElement>('.data-entry-page .page-head');
    expect(head?.querySelectorAll('a').length).toBe(0);
    expect(head?.querySelector('.page-meta')).toBeNull();
    expect(screen.queryByRole('link', { name: '入力済みデータの一覧へ' })).toBeNull();
  });

  it('設備が登録されていなければ、その旨と、設備の管理への案内を示す', async () => {
    renderApp('/data-entry', { 'GET /equipment': () => jsonResponse({ facilities: [] }) });
    expect((await screen.findByTestId('no-equipment')).textContent).toContain(
      '設備が登録されていません',
    );
    expect(screen.getByRole('link', { name: '設備の管理へ' }).getAttribute('href')).toBe(
      '/settings/equipment',
    );
  });

  it('必須の項目が未入力のまま保存すると、項目ごとのエラーを表示し、API は呼ばない', async () => {
    const { calls } = renderApp('/data-entry');
    await screen.findByRole('button', { name: '保存する' });

    fireEvent.change(field('対象の設備'), { target: { value: '' } });
    fireEvent.change(field('計測日時'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: '保存する' }));

    expect(await screen.findByText('対象の設備を選択してください。')).toBeDefined();
    expect(screen.getByText('カテゴリを選択してください。')).toBeDefined();
    expect(screen.getByText('計測日時を入力してください。')).toBeDefined();
    expect(callsOf(calls, 'POST', '/manual-entries')).toHaveLength(0);
  });

  it('カテゴリを選ぶと、そのカテゴリの項目だけを、値の範囲の説明つきで表示する。カテゴリを変えると、入力した値を消す', async () => {
    renderApp('/data-entry');
    await screen.findByRole('button', { name: '保存する' });
    // 設備が選ばれていれば、カテゴリの既定は「すべて」（カテゴリごとの区画に分けて示す）
    expect((field('カテゴリ') as HTMLSelectElement).value).toBe('ALL');
    expect(screen.getByTestId('entry-category-SATISFACTION')).toBeDefined();

    // カテゴリは、対象の設備の種別に合うものだけ選べる。ロボットを選んでから、カテゴリを選ぶ
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'FAILURE' } });

    const items = screen.getByTestId('entry-items');
    expect(within(items).getByLabelText('故障回数（回）')).toBeDefined();
    expect(within(items).getByLabelText('復旧に要した時間（分）')).toBeDefined();
    expect(within(items).getByText('0以上の整数')).toBeDefined();
    expect(within(items).queryByLabelText('操作時間（分）')).toBeNull();

    fireEvent.change(within(items).getByLabelText('故障回数（回）'), { target: { value: '3' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'OPERABILITY' } });
    expect(
      within(screen.getByTestId('entry-items')).getByLabelText<HTMLInputElement>('操作時間（分）')
        .value,
    ).toBe('');
  });

  it('自動取り込みの項目も、手動入力のカテゴリ（稼働情報・収穫情報）で選べる。1 果実あたりの収穫時間は、手動入力の範囲（0〜1800）を示す', async () => {
    renderApp('/data-entry');
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    expect(
      within(field('カテゴリ'))
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toContain('稼働情報');

    fireEvent.change(field('カテゴリ'), { target: { value: 'OPERATION' } });
    const operation = screen.getByTestId('entry-items');
    for (const label of [
      '稼働時間（時間）',
      '待機時間（時間）',
      '収穫稼働時間（時間）',
      '走行停止時間（時間）',
    ]) {
      expect(within(operation).getByLabelText(label)).toBeDefined();
    }

    fireEvent.change(field('カテゴリ'), { target: { value: 'HARVEST' } });
    const harvest = screen.getByTestId('entry-items');
    expect(within(harvest).getByLabelText('収穫数（個）')).toBeDefined();
    expect(within(harvest).getByLabelText('1果実あたりの収穫時間（秒/果実）')).toBeDefined();
    expect(within(harvest).getByText('0以上1800以下の数値')).toBeDefined();
  });

  describe('満足度は、スターで選び、9観点が揃わないと保存できない（D-18）', () => {
    async function openSatisfactionForm(routes: Routes = {}) {
      const rendered = renderApp('/data-entry', routes);
      await screen.findByRole('button', { name: '保存する' });
      fireEvent.change(field('対象の設備'), { target: { value: 'HOUSE-01' } });
      fireEvent.change(field('カテゴリ'), { target: { value: 'SATISFACTION' } });
      return { ...rendered, items: screen.getByTestId('entry-items') };
    }

    it('9観点それぞれに、1〜5 のスターを選ぶグループを表示する（数値の文字入力ではない）', async () => {
      const { items } = await openSatisfactionForm();

      expect(within(items).getAllByRole('radiogroup')).toHaveLength(9);
      for (const label of SATISFACTION_LABELS) {
        expect(within(starGroup(items, label)).getAllByRole('radio')).toHaveLength(5);
      }
      // 入力欄の名前は、観点の名前だけ（「満足度（」を付けない）
      expect(
        within(items)
          .getAllByRole('radiogroup')
          .map(
            (group) =>
              document.getElementById(group.getAttribute('aria-labelledby') ?? '')?.textContent,
          ),
      ).toEqual(SATISFACTION_LABELS);
      expect(within(items).queryByRole('textbox')).toBeNull();
      expect(within(items).queryByRole('spinbutton')).toBeNull();
      expect(within(items).getByText('9観点すべてを選んでください（1〜5 スター）。')).toBeDefined();
    });

    it('スターを選ぶと、その値が選ばれた状態になる。選び直せる', async () => {
      const { items } = await openSatisfactionForm();

      pickStars(items, '収穫精度', 4);
      expect(starRadio(items, '収穫精度', 4).checked).toBe(true);
      pickStars(items, '収穫精度', 2);

      expect(starRadio(items, '収穫精度', 2).checked).toBe(true);
      expect(starRadio(items, '収穫精度', 4).checked).toBe(false);
    });

    it('何も選ばずに保存すると、9観点すべてのエラーを示し、API は呼ばない', async () => {
      const { calls, items } = await openSatisfactionForm();

      fireEvent.click(screen.getByRole('button', { name: '保存する' }));

      for (const label of SATISFACTION_LABELS) {
        expect(await screen.findByText(`満足度（${label}）を選択してください。`)).toBeDefined();
        expect(starGroup(items, label).getAttribute('aria-invalid')).toBe('true');
      }
      expect(callsOf(calls, 'POST', '/manual-entries')).toHaveLength(0);
    });

    it('一部の観点だけを選んで保存すると、選んでいない観点のエラーだけを示し、API は呼ばない', async () => {
      const { calls, items } = await openSatisfactionForm();
      for (const label of SATISFACTION_LABELS.slice(1)) {
        pickStars(items, label, 3);
      }

      fireEvent.click(screen.getByRole('button', { name: '保存する' }));

      expect(await screen.findByText('満足度（収穫精度）を選択してください。')).toBeDefined();
      expect(screen.getAllByText(/を選択してください/)).toHaveLength(1);
      expect(callsOf(calls, 'POST', '/manual-entries')).toHaveLength(0);
    });

    it('9観点すべてを選んで保存すると、9観点の整数の値を送り、保存後は選択を空に戻す', async () => {
      const { calls, items } = await openSatisfactionForm({
        'POST /manual-entries': () => jsonResponse(SAVED, 201),
      });
      SATISFACTION_LABELS.forEach((label, index) => {
        pickStars(items, label, (index % 5) + 1);
      });

      fireEvent.click(screen.getByRole('button', { name: '保存する' }));

      await screen.findByTestId('entry-result');
      expect(callsOf(calls, 'POST', '/manual-entries')[0]?.body).toMatchObject({
        equipmentId: 'HOUSE-01',
        category: 'SATISFACTION',
        items: Object.fromEntries(
          SATISFACTION_TARGET_VIEWPOINT_IDS.map((viewpointId, index) => [
            satisfactionItemKey(viewpointId),
            (index % 5) + 1,
          ]),
        ),
      });
      expect(
        within(screen.getByTestId('entry-items')).queryAllByRole('radio', { checked: true }),
      ).toHaveLength(0);
    });

    it('スターは、観点ごとに 1 つのラジオのグループ（矢印キーで選べ、Tab の停止は 1 つ）', async () => {
      const { items } = await openSatisfactionForm();
      const radios = within(starGroup(items, '収穫精度')).getAllByRole<HTMLInputElement>('radio');

      expect(new Set(radios.map((radio) => radio.name)).size).toBe(1);
      expect(radios.map((radio) => radio.value)).toEqual(['1', '2', '3', '4', '5']);
    });
  });

  it('項目を1つも入力していなければ、「1つ以上の項目を入力」のエラー。数値でない値・範囲外の値は、項目ごとのエラー', async () => {
    const { calls } = renderApp('/data-entry');
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'FAILURE' } });

    fireEvent.click(screen.getByRole('button', { name: '保存する' }));
    expect(await screen.findByText('1つ以上の項目を入力してください。')).toBeDefined();

    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: 'abc' } });
    fireEvent.change(screen.getByLabelText('復旧に要した時間（分）'), { target: { value: '-5' } });
    fireEvent.click(screen.getByRole('button', { name: '保存する' }));

    expect(await screen.findByText('故障回数は0以上の整数で指定してください。')).toBeDefined();
    expect(screen.getByText('復旧に要した時間は0以上の数値で指定してください。')).toBeDefined();
    expect(callsOf(calls, 'POST', '/manual-entries')).toHaveLength(0);
  });

  it('計測日時が未来・備考が上限を超える場合は、エラーを表示する', async () => {
    renderApp('/data-entry');
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'FAILURE' } });
    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: '1' } });
    fireEvent.change(field('計測日時'), { target: { value: '2999-01-01T00:00' } });
    fireEvent.change(field('備考'), { target: { value: 'あ'.repeat(2001) } });

    fireEvent.click(screen.getByRole('button', { name: '保存する' }));

    expect(await screen.findByText('計測日時に未来の日時は指定できません。')).toBeDefined();
    expect(screen.getByText('備考は2000文字以内で入力してください。')).toBeDefined();
  });

  it('保存: 日本時間の計測日時を UTC にして送り、入力した項目だけを送る。保存後は、関連観点のステータスを示し、フォームをクリアして、設備・カテゴリを引き継ぐ', async () => {
    const { calls } = renderApp('/data-entry', {
      'POST /manual-entries': () => jsonResponse(SAVED, 201),
    });
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'FAILURE' } });
    fireEvent.change(field('計測日時'), { target: { value: '2026-10-09T11:00' } });
    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: ' 2 ' } });
    fireEvent.change(field('備考'), { target: { value: 'ケーブルを交換した' } });

    fireEvent.click(screen.getByRole('button', { name: '保存する' }));

    const result = await screen.findByTestId('entry-result');
    expect(callsOf(calls, 'POST', '/manual-entries')[0]?.body).toEqual({
      equipmentId: 'ROBOT-01',
      category: 'FAILURE',
      observedAt: '2026-10-09T02:00:00.000Z',
      items: { failureCount: 2 },
      note: 'ケーブルを交換した',
    });
    expect(within(result).getByTestId('related-durability').textContent).toContain('耐久性');
    expect(within(result).getByTestId('related-maintainability').textContent).toContain(
      'メンテナンス性',
    );
    expect(within(result).getByRole('link', { name: '耐久性' }).getAttribute('href')).toBe(
      '/viewpoints/durability',
    );
    expect(screen.getByLabelText<HTMLInputElement>('故障回数（回）').value).toBe('');
    expect((field('備考') as HTMLTextAreaElement).value).toBe('');
    expect((field('対象の設備') as HTMLSelectElement).value).toBe('ROBOT-01');
    expect(
      JSON.parse(window.localStorage.getItem('smart-farm:last-entry-target') ?? 'null'),
    ).toEqual({ equipmentId: 'ROBOT-01' });
  });

  it('SC-06-3: 保存結果のパネルは、role="status" で、保存後に画面内へスクロールする（保存のたびに）。フォーカスは、結果へ移さない', async () => {
    const scroll = stubScrollIntoView();
    renderApp('/data-entry', {
      'POST /manual-entries': () => jsonResponse(SAVED, 201),
    });
    await screen.findByRole('button', { name: '保存する' });
    expect(screen.queryByTestId('entry-result')).toBeNull();
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'FAILURE' } });
    fireEvent.change(field('計測日時'), { target: { value: '2026-10-09T11:00' } });
    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: '2' } });
    const save = screen.getByRole('button', { name: '保存する' });
    save.focus();
    fireEvent.click(save);

    const result = await screen.findByTestId('entry-result');

    expect(result.getAttribute('role')).toBe('status');
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toBe(result);
    expect(scroll.mock.calls[0]?.[0]).toMatchObject({ block: 'nearest' });
    // フォーカスを、結果へ移さない（保存中は、保存ボタンが無効になり、実際のブラウザでは、フォーカスがボタンから外れる）
    expect(result.contains(document.activeElement)).toBe(false);

    // 2 回目の保存でも、もう一度スクロールする（新しい結果が現れたとき）
    fireEvent.change(field('計測日時'), { target: { value: '2026-10-09T12:00' } });
    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: '保存する' }));
    await waitFor(() => {
      expect(scroll).toHaveBeenCalledTimes(2);
    });
    expect(scroll.mock.contexts[1]).toBe(screen.getByTestId('entry-result'));
  });

  describe('保存の結果: 評価に使われない項目を示す（D-26。SC-06-5）', () => {
    const ALL_AUTO = [
      { horizon: 'SHORT', periodDays: null },
      { horizon: 'LONG', periodDays: 1 },
      { horizon: 'LONG', periodDays: 7 },
    ];
    const NOT_USED_SENTENCE =
      'この期間は自動取り込みの値を使うため、この入力は評価に使われません（「現在」の判定は、直近 24 時間で見た近似です）。';

    async function saveWith(response: Record<string, unknown>): Promise<HTMLElement> {
      renderApp('/data-entry', {
        'POST /manual-entries': () => jsonResponse({ ...SAVED, ...response }, 201),
      });
      await screen.findByRole('button', { name: '保存する' });
      fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
      fireEvent.change(field('カテゴリ'), { target: { value: 'HARVEST' } });
      fireEvent.change(screen.getByLabelText('収穫数（個）'), { target: { value: '1700' } });
      fireEvent.click(screen.getByRole('button', { name: '保存する' }));
      return await screen.findByTestId('entry-result');
    }

    it('評価に使われない項目を、項目名とともに一覧し、「この期間は自動取り込みの値を使うため、この入力は評価に使われません」と示す。保存は、できている', async () => {
      const result = await saveWith({
        evaluation: 'DONE',
        usage: [
          { itemKey: 'harvestCount', used: false, autoPriorityPeriods: ALL_AUTO },
          { itemKey: 'harvestSecondsPerFruit', used: true, autoPriorityPeriods: [] },
        ],
      });

      const notice = within(result).getByTestId('usage-notice');
      expect(notice.textContent).toContain('評価に使われない項目があります');
      expect(notice.textContent).toContain('入力は保存されています');
      expect(within(notice).getByTestId('usage-harvestCount').textContent).toBe(
        `収穫数: ${NOT_USED_SENTENCE}`,
      );
      // 使われる項目は、一覧に出さない
      expect(within(notice).queryByTestId('usage-harvestSecondsPerFruit')).toBeNull();
      // 保存の結果（見出し・関連観点のステータス）は、そのまま
      expect(within(result).getByRole('heading').textContent).toBe('保存しました');
      expect(within(result).getByTestId('related-durability')).toBeDefined();
    });

    it('すべての項目が使われる（自動取り込みの値がない）ときは、何も示さない。応答に usage がなくても、従来どおり', async () => {
      const used = await saveWith({
        usage: [{ itemKey: 'harvestCount', used: true, autoPriorityPeriods: [] }],
      });
      expect(within(used).queryByTestId('usage-notice')).toBeNull();
    });

    it('応答に usage がなければ（従来の応答）、何も示さない', async () => {
      const result = await saveWith({});

      expect(within(result).queryByTestId('usage-notice')).toBeNull();
    });

    it('一部の評価の期間でだけ、自動取り込みの値を使うときは、その期間を示す（ほかの期間では、使われる）', async () => {
      const result = await saveWith({
        usage: [
          {
            itemKey: 'harvestCount',
            used: true,
            autoPriorityPeriods: [
              { horizon: 'LONG', periodDays: 7 },
              { horizon: 'LONG', periodDays: 30 },
            ],
          },
        ],
      });

      const text = within(result).getByTestId('usage-harvestCount').textContent;
      expect(text).toBe(
        '収穫数: 長期視点（直近7日）・長期視点（直近30日）の評価では、自動取り込みの値を使うため、この入力は使われません。',
      );
    });

    it('評価の更新が定期の評価（DEFERRED。AWS）でも、同じ表示（観測値から判定するため）', async () => {
      const result = await saveWith({
        evaluation: 'DEFERRED',
        usage: [{ itemKey: 'harvestCount', used: false, autoPriorityPeriods: ALL_AUTO }],
      });

      expect(within(result).getByTestId('usage-harvestCount').textContent).toContain(
        NOT_USED_SENTENCE,
      );
    });

    it('次の保存で、使われる入力になれば、前の表示は消える', async () => {
      const responses = [
        { usage: [{ itemKey: 'harvestCount', used: false, autoPriorityPeriods: ALL_AUTO }] },
        { usage: [{ itemKey: 'harvestCount', used: true, autoPriorityPeriods: [] }] },
      ];
      renderApp('/data-entry', {
        'POST /manual-entries': () => jsonResponse({ ...SAVED, ...responses.shift() }, 201),
      });
      await screen.findByRole('button', { name: '保存する' });
      fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
      fireEvent.change(field('カテゴリ'), { target: { value: 'HARVEST' } });
      fireEvent.change(screen.getByLabelText('収穫数（個）'), { target: { value: '1700' } });
      fireEvent.click(screen.getByRole('button', { name: '保存する' }));
      await screen.findByTestId('usage-notice');

      fireEvent.change(screen.getByLabelText('収穫数（個）'), { target: { value: '1800' } });
      fireEvent.click(screen.getByRole('button', { name: '保存する' }));

      await waitFor(() => {
        expect(screen.queryByTestId('usage-notice')).toBeNull();
      });
    });
  });

  describe('ステータスコード（文字列の項目）は、登録済みのコードから選ぶ', () => {
    it('ステータスのカテゴリで、登録済みのコードを、名称（コード）の選択肢で示す（削除済みは、出ない）。選んだコードを、文字列で送る', async () => {
      const { calls } = renderApp('/data-entry', {
        'GET /status-codes': () =>
          jsonResponse({
            items: [
              { code: 'HARVESTING', name: '収穫中', category: 'NORMAL', isDeleted: false },
              { code: 'FALLEN', name: '転倒（姿勢異常）', category: 'ERROR', isDeleted: false },
            ],
          }),
        'POST /manual-entries': () => jsonResponse(SAVED, 201),
      });
      await screen.findByRole('button', { name: '保存する' });
      fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
      fireEvent.change(field('カテゴリ'), { target: { value: 'STATUS' } });
      fireEvent.change(field('計測日時'), { target: { value: '2026-10-09T11:00' } });

      const select = await within(screen.getByTestId('entry-items')).findByLabelText(
        'ステータスコード',
      );
      await waitFor(() => {
        expect(
          within(select)
            .getAllByRole('option')
            .map((option) => option.textContent),
        ).toEqual(['選択してください', '収穫中（HARVESTING）', '転倒（姿勢異常）（FALLEN）']);
      });
      fireEvent.change(select, { target: { value: 'FALLEN' } });
      fireEvent.click(screen.getByRole('button', { name: '保存する' }));

      await screen.findByTestId('entry-result');
      expect(callsOf(calls, 'POST', '/manual-entries')[0]?.body).toEqual({
        equipmentId: 'ROBOT-01',
        category: 'STATUS',
        observedAt: '2026-10-09T02:00:00.000Z',
        items: { statusCode: 'FALLEN' },
      });
    });

    it('コードを選ばずに保存すると、選択を求めるエラーを示し、送らない', async () => {
      const { calls } = renderApp('/data-entry', {
        'POST /manual-entries': () => jsonResponse(SAVED, 201),
      });
      await screen.findByRole('button', { name: '保存する' });
      fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
      fireEvent.change(field('カテゴリ'), { target: { value: 'STATUS' } });
      fireEvent.change(field('計測日時'), { target: { value: '2026-10-09T11:00' } });

      fireEvent.click(screen.getByRole('button', { name: '保存する' }));

      expect(await screen.findByText('1つ以上の項目を入力してください。')).toBeDefined();
      expect(callsOf(calls, 'POST', '/manual-entries')).toHaveLength(0);
    });

    it('入力済みデータの一覧に、コードの文字列を示す', async () => {
      renderApp('/data-entry/list', {
        'GET /manual-entries': () =>
          jsonResponse({
            items: [manualEntry({ category: 'STATUS', items: { statusCode: 'FALLEN' } })],
            nextCursor: null,
          }),
      });

      const row = await screen.findByTestId('entry-row');

      expect(row.textContent).toContain('ステータスコード');
      expect(row.textContent).toContain('FALLEN');
    });
  });

  it.each([
    ['DEFERRED', '数分かかります', '前回の評価のステータスです'],
    ['CURRENT', '「現在」の評価を更新しました', '「期間の評価」の更新は、定期の評価で行われ'],
    ['DONE', '評価を更新しました', '現在のステータスです'],
    [undefined, '評価を更新しました', '現在のステータスです'],
  ])(
    '保存後の説明は、評価の状態（%s）に合わせる。遅延（DEFERRED）なら、反映に数分かかり、前回の評価のステータスであることを示す',
    async (evaluation, expectedLead, expectedStatusNote) => {
      renderApp('/data-entry', {
        'POST /manual-entries': () =>
          jsonResponse({ ...SAVED, ...(evaluation === undefined ? {} : { evaluation }) }, 201),
      });
      await screen.findByRole('button', { name: '保存する' });
      fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
      fireEvent.change(field('カテゴリ'), { target: { value: 'FAILURE' } });
      fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: '1' } });

      fireEvent.click(screen.getByRole('button', { name: '保存する' }));

      const lead = (await screen.findByTestId('entry-lead')).textContent;
      expect(lead).toContain(expectedLead);
      expect(lead).toContain(expectedStatusNote);
    },
  );

  it('関連する観点のステータスは、「現在」と「期間の評価」を別々に示す（短期と長期の悪い方に合成しない）。短期を持たない観点は、「期間の評価」だけ。まだ評価がなければ、その旨', async () => {
    renderApp('/data-entry', {
      'POST /manual-entries': () =>
        jsonResponse(
          {
            ...SAVED,
            evaluation: 'CURRENT',
            viewpointStatuses: [
              ...SAVED.viewpointStatuses,
              {
                viewpointId: 'safety',
                name: '安全性',
                status: 'ERROR',
                current: 'ERROR',
                period: null,
              },
            ],
          },
          201,
        ),
    });
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'FAILURE' } });
    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: '1' } });

    fireEvent.click(screen.getByRole('button', { name: '保存する' }));

    const result = await screen.findByTestId('entry-result');
    // 短期を持つ観点: 「現在」と「期間の評価」の 2 つ（状態が違ってよい）
    const maintainability = within(result).getByTestId('related-maintainability');
    expect(within(maintainability).getByTestId('related-current-maintainability').textContent).toBe(
      '現在注意',
    );
    expect(within(maintainability).getByTestId('related-period-maintainability').textContent).toBe(
      '期間の評価正常',
    );
    // 短期を持たない観点: 「期間の評価」だけ
    const durability = within(result).getByTestId('related-durability');
    expect(within(durability).queryByTestId('related-current-durability')).toBeNull();
    expect(within(durability).getByTestId('related-period-durability').textContent).toBe(
      '期間の評価注意',
    );
    // 「期間の評価」がまだない観点（定期の評価が、まだ）
    expect(within(result).getByTestId('related-current-safety').textContent).toBe('現在異常');
    expect(within(result).getByTestId('related-period-safety').textContent).toBe(
      '期間の評価まだ評価されていません',
    );
  });

  it('備考が空なら、備考を送らない。関連する観点がなければ、その旨を示す', async () => {
    const { calls } = renderApp('/data-entry', {
      'POST /manual-entries': () => jsonResponse({ ...SAVED, viewpointStatuses: [] }, 201),
    });
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'FAILURE' } });
    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: '0' } });
    fireEvent.change(field('備考'), { target: { value: '   ' } });

    fireEvent.click(screen.getByRole('button', { name: '保存する' }));

    expect((await screen.findByTestId('entry-result')).textContent).toContain(
      '関連する観点の評価は、まだありません',
    );
    expect(callsOf(calls, 'POST', '/manual-entries')[0]?.body).not.toHaveProperty('note');
  });

  it('次に開いたときは、直前に入力した設備を選んでおく。カテゴリは、記憶せず、いつも「すべて」にする（以前に保存した、カテゴリを含む記憶でも）', async () => {
    window.localStorage.setItem(
      'smart-farm:last-entry-target',
      JSON.stringify({ equipmentId: 'SENSOR-01', category: 'ENVIRONMENT' }),
    );
    renderApp('/data-entry');
    await screen.findByRole('button', { name: '保存する' });
    expect((field('対象の設備') as HTMLSelectElement).value).toBe('SENSOR-01');
    expect((field('カテゴリ') as HTMLSelectElement).value).toBe('ALL');
  });

  describe('対象の設備の初期値: リンクで明示された設備（?equipmentId=。「対応の結果を記録する」から。SC-02-10）', () => {
    it('直前に入力した設備の記憶があっても、リンクの設備を選ぶ（記憶したカテゴリは、その設備の種別に合わないので、「すべて」にする）', async () => {
      window.localStorage.setItem(
        'smart-farm:last-entry-target',
        JSON.stringify({ equipmentId: 'SENSOR-01', category: 'ENVIRONMENT' }),
      );
      renderApp('/data-entry?equipmentId=ROBOT-01');
      await screen.findByRole('button', { name: '保存する' });

      expect((field('対象の設備') as HTMLSelectElement).value).toBe('ROBOT-01');
      expect((field('カテゴリ') as HTMLSelectElement).value).toBe('ALL');
    });

    it('記憶したカテゴリが、リンクの設備の種別に合うときも、使わず、「すべて」にする', async () => {
      window.localStorage.setItem(
        'smart-farm:last-entry-target',
        JSON.stringify({ equipmentId: 'ROBOT-01', category: 'FAILURE' }),
      );
      renderApp('/data-entry?equipmentId=ROBOT-02', {
        'GET /equipment': () => jsonResponse(twoFacilityTree()),
      });
      await screen.findByRole('button', { name: '保存する' });

      expect((field('対象の設備') as HTMLSelectElement).value).toBe('ROBOT-02');
      expect((field('カテゴリ') as HTMLSelectElement).value).toBe('ALL');
    });

    it('記憶がなければ、ダッシュボードの対象より、リンクの設備を優先する', async () => {
      renderApp('/data-entry?equipmentId=SENSOR-01');
      await screen.findByRole('button', { name: '保存する' });

      expect((field('対象の設備') as HTMLSelectElement).value).toBe('SENSOR-01');
    });

    it('リンクの設備が、一覧にないときは、無視する（従来の優先順位: 記憶、ダッシュボードの対象）', async () => {
      window.localStorage.setItem(
        'smart-farm:last-entry-target',
        JSON.stringify({ equipmentId: 'SENSOR-01', category: 'ENVIRONMENT' }),
      );
      const remembered = renderApp('/data-entry?equipmentId=NO-SUCH');
      await screen.findByRole('button', { name: '保存する' });
      expect((field('対象の設備') as HTMLSelectElement).value).toBe('SENSOR-01');
      remembered.unmount();

      window.localStorage.clear();
      renderApp('/data-entry?equipmentId=NO-SUCH');
      await screen.findByRole('button', { name: '保存する' });
      expect((field('対象の設備') as HTMLSelectElement).value).toBe('HOUSE-01');
    });

    it('通常の入口（クエリなし）は、従来どおり、記憶した設備を使う', async () => {
      window.localStorage.setItem(
        'smart-farm:last-entry-target',
        JSON.stringify({ equipmentId: 'SENSOR-01', category: 'ENVIRONMENT' }),
      );
      renderApp('/data-entry');
      await screen.findByRole('button', { name: '保存する' });

      expect((field('対象の設備') as HTMLSelectElement).value).toBe('SENSOR-01');
    });
  });

  describe('カテゴリの既定は、いつも「すべて」（新規の入力）', () => {
    it('設備を選ぶと、カテゴリは「すべて」になる', async () => {
      renderApp('/data-entry');
      await screen.findByRole('button', { name: '保存する' });
      fireEvent.change(field('対象の設備'), { target: { value: '' } });
      fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });

      expect((field('カテゴリ') as HTMLSelectElement).value).toBe('ALL');
    });

    it('1 つのカテゴリを保存したあとに、開き直しても、カテゴリは「すべて」（設備だけを引き継ぐ）', async () => {
      const first = renderApp('/data-entry', {
        'POST /manual-entries': () => jsonResponse(SAVED, 201),
      });
      await screen.findByRole('button', { name: '保存する' });
      fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
      fireEvent.change(field('カテゴリ'), { target: { value: 'FAILURE' } });
      fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: '1' } });
      fireEvent.click(screen.getByRole('button', { name: '保存する' }));
      await screen.findByTestId('entry-result');
      first.unmount();

      renderApp('/data-entry');
      await screen.findByRole('button', { name: '保存する' });

      expect((field('対象の設備') as HTMLSelectElement).value).toBe('ROBOT-01');
      expect((field('カテゴリ') as HTMLSelectElement).value).toBe('ALL');
    });
  });

  it.each([
    ['JSON ではない', 'not-json'],
    ['形が違う', JSON.stringify({ equipmentId: 1 })],
    ['null', 'null'],
  ])('記憶の内容が%sときは、無視して、カテゴリは「すべて」にする', async (_name, stored) => {
    window.localStorage.setItem('smart-farm:last-entry-target', stored);
    renderApp('/data-entry');
    await screen.findByRole('button', { name: '保存する' });
    expect((field('カテゴリ') as HTMLSelectElement).value).toBe('ALL');
  });

  it('記憶の保存・読み出しができない環境でも、保存できる', async () => {
    const getItem = vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => {
      throw new Error('使えません');
    });
    const setItem = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new Error('使えません');
    });
    renderApp('/data-entry', { 'POST /manual-entries': () => jsonResponse(SAVED, 201) });
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'FAILURE' } });
    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: '1' } });

    fireEvent.click(screen.getByRole('button', { name: '保存する' }));

    expect(await screen.findByTestId('entry-result')).toBeDefined();
    getItem.mockRestore();
    setItem.mockRestore();
  });

  it('サーバーが項目ごとのエラーを返したら、その項目に表示する。それ以外のエラーは、画面全体に表示する', async () => {
    let attempt = 0;
    renderApp('/data-entry', {
      'POST /manual-entries': () => {
        attempt += 1;
        return attempt === 1
          ? errorBody(422, 'VALIDATION_ERROR', '入力内容を確認してください', [
              { name: 'items.failureCount', message: 'サーバー側の検証: 範囲外です' },
            ])
          : errorBody(500, 'INTERNAL_ERROR', '保存できませんでした');
      },
    });
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'FAILURE' } });
    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: '1' } });

    fireEvent.click(screen.getByRole('button', { name: '保存する' }));
    expect(await screen.findByText('サーバー側の検証: 範囲外です')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: '保存する' }));
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe('保存できませんでした');
    });
  });

  it('入力のクリア: 入力した値・備考・エラーを消す', async () => {
    renderApp('/data-entry');
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'FAILURE' } });
    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: '保存する' }));
    await screen.findByText('故障回数は0以上の整数で指定してください。');

    fireEvent.click(screen.getByRole('button', { name: '入力のクリア' }));

    expect(screen.queryByText('故障回数は0以上の整数で指定してください。')).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>('故障回数（回）').value).toBe('');
  });

  it('保存直後の結果には、入力済みデータの一覧へのリンクを添える（画面上部のリンクの代わり）', async () => {
    renderApp('/data-entry', { 'POST /manual-entries': () => jsonResponse(SAVED, 201) });
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'FAILURE' } });
    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: '保存する' }));

    const result = await screen.findByTestId('entry-result');
    expect(
      within(result).getByRole('link', { name: '入力済みデータの一覧へ' }).getAttribute('href'),
    ).toBe('/data-entry/list');
  });
});

function listRoutes(items = [manualEntry()], nextCursor: string | null = null): Routes {
  return { 'GET /manual-entries': () => jsonResponse({ items, nextCursor }) };
}

describe('入力済みデータ一覧（UC-18。SC-07）', () => {
  it('入力データを、計測日時・設備・カテゴリ・項目と値（単位つき）・入力者・備考で表示する。設備が階層にない場合は設備ID、備考がなければ「—」、未知の項目は項目名のまま', async () => {
    renderApp(
      '/data-entry/list',
      listRoutes([
        manualEntry(),
        manualEntry({
          entryId: 'e-2',
          equipmentId: 'ROBOT-99' as never,
          items: { unknownItem: 5 },
          note: undefined,
        }),
      ]),
    );

    const rows = await screen.findAllByTestId('entry-row');

    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain('収穫ロボット1');
    expect(rows[0]?.textContent).toContain('故障情報');
    expect(rows[0]?.textContent).toContain('故障回数: 2回');
    expect(rows[0]?.textContent).toContain('復旧に要した時間: 90分');
    expect(rows[0]?.textContent).toContain('ケーブルを交換した');
    expect(rows[1]?.textContent).toContain('ROBOT-99');
    expect(rows[1]?.textContent).toContain('unknownItem: 5');
    expect(rows[1]?.querySelectorAll('td')[5]?.textContent).toBe('—');
  });

  it('入力者は、「ユーザー名（ID）」で表示する。ユーザー名がなければ（削除済みの利用者）、ID だけを表示する（SC-07-7）', async () => {
    renderApp(
      '/data-entry/list',
      listRoutes([
        manualEntry({ enteredBy: 'worker-1' as never, enteredByName: '作業者1' }),
        manualEntry({ entryId: 'e-2', enteredBy: 'gone-user' as never }),
      ]),
    );

    const rows = await screen.findAllByTestId('entry-row');

    expect(rows[0]?.querySelectorAll('td')[4]?.textContent).toBe('作業者1（worker-1）');
    expect(rows[1]?.querySelectorAll('td')[4]?.textContent).toBe('gone-user');
  });

  it('説明文は、「論理削除」という用語を使わず、削除したデータの扱い（一覧・集計から外れる。変更履歴には残る）を示す', async () => {
    renderApp('/data-entry/list', listRoutes([manualEntry()]));

    await screen.findAllByTestId('entry-row');

    expect(
      screen.getByText(
        '手動で入力したデータの一覧です。誤りは、修正・削除できます。削除したデータは、一覧と集計の対象から外れます。変更履歴には残ります。',
      ),
    ).toBeDefined();
    expect(document.body.textContent).not.toContain('論理削除');
  });

  it('データがなければ、データ入力への案内を表示する。絞り込み中は、案内なしで「該当するデータがありません」', async () => {
    renderApp('/data-entry/list', listRoutes([]));
    expect((await screen.findByTestId('entries-empty')).textContent).toContain(
      '入力済みのデータはありません',
    );
    expect(
      within(screen.getByTestId('entries-empty')).getByRole('link', { name: 'データ入力へ' }),
    ).toBeDefined();
  });

  it('絞り込み中でデータがなければ、該当なしを示す', async () => {
    renderApp('/data-entry/list?q=abc', listRoutes([]));
    const empty = await screen.findByTestId('entries-empty');
    expect(empty.textContent).toBe('該当するデータがありません。');
  });

  it('条件（キーワード・カテゴリ・設備・期間・並べ替え）は、URL と、API のクエリに反映する。期間は日本時間の日の始め・終わり', async () => {
    const { calls } = renderApp('/data-entry/list', listRoutes());
    await screen.findAllByTestId('entry-row');
    const panel = screen.getByRole('region', { name: '検索' });

    fireEvent.change(within(panel).getByLabelText('キーワード'), {
      target: { value: ' ケーブル ' },
    });
    fireEvent.change(within(panel).getByLabelText('カテゴリ'), { target: { value: 'FAILURE' } });
    fireEvent.change(within(panel).getByLabelText('設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(within(panel).getByLabelText('期間（開始日）'), {
      target: { value: '2026-10-01' },
    });
    fireEvent.change(within(panel).getByLabelText('期間（終了日）'), {
      target: { value: '2026-10-09' },
    });
    fireEvent.change(within(panel).getByLabelText('並べ替え'), { target: { value: 'category' } });
    fireEvent.change(within(panel).getByLabelText('並べ替えの向き'), { target: { value: 'asc' } });

    await waitFor(() => {
      const last = callsOf(calls, 'GET', '/manual-entries').at(-1)?.query;
      expect(last?.get('q')).toBe('ケーブル');
      expect(last?.get('category')).toBe('FAILURE');
      expect(last?.get('equipmentId')).toBe('ROBOT-01');
      expect(last?.get('from')).toBe('2026-09-30T15:00:00.000Z');
      expect(last?.get('to')).toBe('2026-10-09T14:59:59.999Z');
      expect(last?.get('sort')).toBe('category');
      expect(last?.get('direction')).toBe('asc');
      expect(last?.get('limit')).toBe('20');
    });
    expect(window.location.search).toContain('sort=category');
  });

  it('キーワードを続けて入力しても、入力が止まってから、最後の値で 1 回だけ、API を呼ぶ', async () => {
    const { calls } = renderApp('/data-entry/list', listRoutes());
    await screen.findAllByTestId('entry-row');
    const before = callsOf(calls, 'GET', '/manual-entries').length;
    const keyword = screen.getByLabelText('キーワード');

    for (const value of ['k', 'ke', 'kei', 'keib']) {
      fireEvent.change(keyword, { target: { value } });
    }

    await waitFor(() => {
      expect(callsOf(calls, 'GET', '/manual-entries').at(-1)?.query.get('q')).toBe('keib');
    });
    const withQuery = callsOf(calls, 'GET', '/manual-entries')
      .slice(before)
      .filter((call) => call.query.get('q') !== null);
    expect(withQuery).toHaveLength(1);
    expect(window.location.search).toContain('q=keib');
  });

  it('不正なクエリの値（カテゴリ・並べ替え・日付）は、無視する', async () => {
    const { calls } = renderApp(
      '/data-entry/list?category=UNKNOWN&sort=bad&from=xxxx&direction=up',
      listRoutes(),
    );
    await screen.findAllByTestId('entry-row');
    const query = callsOf(calls, 'GET', '/manual-entries')[0]?.query;
    expect(query?.get('category')).toBeNull();
    expect(query?.get('sort')).toBe('observedAt');
    expect(query?.get('from')).toBeNull();
    expect(query?.get('direction')).toBe('desc');
  });

  it('ページ分割: 次へ・前へで、カーソルを使って移動する', async () => {
    const { calls } = renderApp('/data-entry/list', {
      'GET /manual-entries': (request) =>
        request.query.get('cursor') === 'c-2'
          ? jsonResponse({ items: [manualEntry({ entryId: 'e-9' })], nextCursor: null })
          : jsonResponse({ items: [manualEntry()], nextCursor: 'c-2' }),
    });
    await screen.findAllByTestId('entry-row');

    fireEvent.click(screen.getByRole('button', { name: '次へ' }));
    await waitFor(() => {
      expect(screen.getByTestId('pager-page').textContent).toBe('2');
    });
    expect(callsOf(calls, 'GET', '/manual-entries').at(-1)?.query.get('cursor')).toBe('c-2');
    fireEvent.click(screen.getByRole('button', { name: '前へ' }));
    await waitFor(() => {
      expect(screen.getByTestId('pager-page').textContent).toBe('1');
    });
  });

  it('入力の権限がなければ、操作の列を表示しない。変更履歴の権限があれば、行の「履歴」のリンクを表示する（画面上部に、変更履歴へのリンクは置かない）', async () => {
    renderApp('/data-entry/list', listRoutes(), { login: loginWith(['audit:read']) });
    await screen.findAllByTestId('entry-row');
    expect(screen.queryByRole('button', { name: '修正' })).toBeNull();
    expect(screen.getAllByRole('link', { name: '履歴' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: '変更履歴を見る' })).toBeNull();
  });

  it('変更履歴の権限がなければ、行の「履歴」のリンクを表示しない', async () => {
    renderApp('/data-entry/list', listRoutes(), { login: loginWith(['manual-entry:write']) });
    await screen.findAllByTestId('entry-row');
    expect(screen.queryByRole('link', { name: '履歴' })).toBeNull();
  });

  it('画面上部に、ほかの画面へのリンク（データ入力・入力済みのデータ・変更履歴）を置かない。移動は、サイドバーだけ', async () => {
    renderApp('/data-entry/list', listRoutes(), {
      login: loginWith(['audit:read', 'manual-entry:write']),
    });
    await screen.findAllByTestId('entry-row');
    const head = document.querySelector<HTMLElement>('.entry-list-page .page-head');
    expect(head?.querySelectorAll('a').length).toBe(0);
    expect(head?.querySelector('.page-meta')).toBeNull();
  });

  it('修正: 入力内容をフォームに表示し、保存すると、更新の API を呼び、一覧を読み直して「修正しました」', async () => {
    let updated = false;
    const { calls } = renderApp('/data-entry/list', {
      'GET /manual-entries': () =>
        jsonResponse({
          items: [updated ? manualEntry({ items: { failureCount: 5 } }) : manualEntry()],
          nextCursor: null,
        }),
      'PUT /manual-entries/e-1': () => {
        updated = true;
        return jsonResponse(SAVED);
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: '修正' }));
    const edit = await screen.findByTestId('entry-edit');
    expect(within(edit).getByLabelText<HTMLInputElement>('故障回数（回）').value).toBe('2');
    fireEvent.change(within(edit).getByLabelText('故障回数（回）'), { target: { value: '5' } });

    fireEvent.click(within(edit).getByRole('button', { name: '保存' }));

    await screen.findByTestId('entries-notice');
    expect(resultTitle()).toBe('修正しました');
    expect(callsOf(calls, 'PUT', '/manual-entries/e-1')[0]?.body).toMatchObject({
      items: { failureCount: 5, recoveryMinutes: 90 },
    });
    expect(screen.queryByTestId('entry-edit')).toBeNull();
    await waitFor(() => {
      expect(screen.getAllByTestId('entry-row')[0]?.textContent).toContain('故障回数: 5回');
    });
  });

  it('修正: 一部の観点だけの既存の満足度の入力は、未入力の観点を空のまま示し、9観点を揃えるまで保存できない', async () => {
    const legacy = manualEntry({
      equipmentId: toEquipmentId('HOUSE-01'),
      category: 'SATISFACTION',
      items: { 'satisfaction.safety': 3 },
    });
    const { calls } = renderApp('/data-entry/list', {
      'GET /manual-entries': () => jsonResponse({ items: [legacy], nextCursor: null }),
      'PUT /manual-entries/e-1': () => jsonResponse(SAVED),
    });
    fireEvent.click(await screen.findByRole('button', { name: '修正' }));
    const edit = await screen.findByTestId('entry-edit');
    expect(starRadio(edit, '安全性', 3).checked).toBe(true);

    fireEvent.click(within(edit).getByRole('button', { name: '保存' }));

    expect(await within(edit).findByText('満足度（収穫精度）を選択してください。')).toBeDefined();
    expect(callsOf(calls, 'PUT', '/manual-entries/e-1')).toHaveLength(0);

    for (const label of SATISFACTION_LABELS.filter((item) => item !== '安全性')) {
      pickStars(edit, label, 5);
    }
    fireEvent.click(within(edit).getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(callsOf(calls, 'PUT', '/manual-entries/e-1')).toHaveLength(1);
    });
    expect(callsOf(calls, 'PUT', '/manual-entries/e-1')[0]?.body).toMatchObject({
      items: { 'satisfaction.safety': 3, 'satisfaction.harvestAccuracy': 5 },
    });
  });

  describe('修正は、ダイアログで行う（SC-07-2）', () => {
    it('「修正」で、ダイアログ（名前は「入力内容の修正」）が開き、表の上のパネルは出ない。入力内容を表示する', async () => {
      renderApp('/data-entry/list', listRoutes());
      const button = await screen.findByRole('button', { name: '修正' });

      fireEvent.click(button);

      const dialog = screen.getByRole('dialog', { name: '入力内容の修正' });
      expect(dialog).toBe(screen.getByTestId('entry-edit'));
      expect(dialog.getAttribute('aria-modal')).toBe('true');
      expect(dialog.closest('section.panel')).toBeNull();
      expect(within(dialog).getByLabelText<HTMLInputElement>('故障回数（回）').value).toBe('2');
    });

    it('キャンセルで閉じ、「修正」のボタンへフォーカスが戻る', async () => {
      renderApp('/data-entry/list', listRoutes());
      const button = await screen.findByRole('button', { name: '修正' });
      button.focus();
      fireEvent.click(button);
      const edit = await screen.findByTestId('entry-edit');

      fireEvent.click(within(edit).getByRole('button', { name: 'キャンセル' }));

      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(button);
    });

    it('Esc と ✕ のボタンでも閉じる（そのたびに、API は呼ばない）', async () => {
      const { calls } = renderApp('/data-entry/list', listRoutes());
      const button = await screen.findByRole('button', { name: '修正' });
      fireEvent.click(button);
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();

      fireEvent.click(button);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '閉じる' }));

      expect(screen.queryByRole('dialog')).toBeNull();
      expect(callsOf(calls, 'PUT', '/manual-entries/e-1')).toHaveLength(0);
    });

    it('保存に成功すると閉じる。失敗（サーバーのエラー）では、閉じず、エラーを示す', async () => {
      let failing = true;
      renderApp('/data-entry/list', {
        ...listRoutes(),
        'PUT /manual-entries/e-1': () =>
          failing ? errorBody(500, 'INTERNAL', '保存に失敗しました') : jsonResponse(SAVED),
      });
      fireEvent.click(await screen.findByRole('button', { name: '修正' }));
      const edit = await screen.findByTestId('entry-edit');

      fireEvent.click(within(edit).getByRole('button', { name: '保存' }));

      expect((await within(edit).findByRole('alert')).textContent).toBe('保存に失敗しました');
      expect(screen.getByRole('dialog')).toBe(edit);
      expect(screen.queryByTestId('entries-notice')).toBeNull();

      failing = false;
      fireEvent.click(within(edit).getByRole('button', { name: '保存' }));

      await screen.findByTestId('entries-notice');
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('開いたまま別の行の「修正」に切り替わると、フォームは、切り替え先の行の値になる（前の行の入力を残さない）', async () => {
      renderApp(
        '/data-entry/list',
        listRoutes([
          manualEntry(),
          manualEntry({ entryId: 'e-2', items: { failureCount: 7, recoveryMinutes: 30 } }),
        ]),
      );
      const buttons = await screen.findAllByRole('button', { name: '修正' });
      fireEvent.click(at(buttons, 0));
      const first = await screen.findByTestId('entry-edit');
      fireEvent.change(within(first).getByLabelText('故障回数（回）'), { target: { value: '9' } });

      fireEvent.click(at(buttons, 1));

      const edit = await screen.findByTestId('entry-edit');
      expect(within(edit).getByLabelText<HTMLInputElement>('故障回数（回）').value).toBe('7');
      expect(within(edit).getByLabelText<HTMLInputElement>('復旧に要した時間（分）').value).toBe(
        '30',
      );
    });

    it('同じ行を修正している間は、一覧が読み直されても、入力途中の値を消さない', async () => {
      const { calls } = renderApp('/data-entry/list', listRoutes());
      fireEvent.click(await screen.findByRole('button', { name: '修正' }));
      const edit = await screen.findByTestId('entry-edit');
      fireEvent.change(within(edit).getByLabelText('故障回数（回）'), { target: { value: '9' } });
      const before = callsOf(calls, 'GET', '/manual-entries').length;

      document.dispatchEvent(new Event('visibilitychange'));

      await waitFor(() => {
        expect(callsOf(calls, 'GET', '/manual-entries').length).toBeGreaterThan(before);
      });
      expect(
        within(screen.getByTestId('entry-edit')).getByLabelText<HTMLInputElement>('故障回数（回）')
          .value,
      ).toBe('9');
    });
  });

  describe('修正・削除の後は、評価の更新を示す（D-27）', () => {
    async function updateEntry(): Promise<HTMLElement> {
      fireEvent.click(await screen.findByRole('button', { name: '修正' }));
      fireEvent.click(
        within(await screen.findByTestId('entry-edit')).getByRole('button', { name: '保存' }),
      );
      return await screen.findByTestId('entries-notice');
    }

    async function deleteEntry(): Promise<HTMLElement> {
      fireEvent.click(await screen.findByRole('button', { name: '削除' }));
      fireEvent.click(
        within(await screen.findByTestId('confirm-dialog')).getByRole('button', { name: '削除' }),
      );
      return await screen.findByTestId('entries-notice');
    }

    it('ローカル（DONE）: 修正の後に、「修正しました」と、評価を更新した旨・関連する観点のステータスを示す', async () => {
      renderApp('/data-entry/list', {
        ...listRoutes(),
        'PUT /manual-entries/e-1': () => jsonResponse({ ...SAVED, evaluation: 'DONE' }),
      });

      const result = await updateEntry();

      expect(resultTitle()).toBe('修正しました');
      expect(result.getAttribute('role')).toBe('status');
      expect(within(result).getByTestId('entry-lead').textContent).toBe(
        '入力内容を修正し、評価を更新しました。関連する観点の現在のステータスです。',
      );
      expect(within(result).getByTestId('related-durability').textContent).toContain('耐久性');
      expect(
        within(result).getByRole('link', { name: 'メンテナンス性' }).getAttribute('href'),
      ).toBe('/viewpoints/maintainability');
      // 一覧の画面なので、一覧へのリンクは出さない
      expect(within(result).queryByRole('link', { name: '入力済みデータの一覧へ' })).toBeNull();
    });

    it('修正の後も、評価に使われない項目を、データ入力（SC-06）と同じ部品で示す（SC-06-5）', async () => {
      const unused = [{ horizon: 'SHORT', periodDays: null }];
      renderApp('/data-entry/list', {
        ...listRoutes(),
        'PUT /manual-entries/e-1': () =>
          jsonResponse({
            ...SAVED,
            evaluation: 'DONE',
            usage: [{ itemKey: 'harvestCount', used: false, autoPriorityPeriods: unused }],
          }),
      });

      const result = await updateEntry();

      expect(within(result).getByTestId('usage-harvestCount').textContent).toBe(
        '収穫数: この期間は自動取り込みの値を使うため、この入力は評価に使われません（「現在」の判定は、直近 24 時間で見た近似です）。',
      );
    });

    it('削除の後は、評価に使われるかを示さない', async () => {
      renderApp('/data-entry/list', {
        ...listRoutes(),
        'DELETE /manual-entries/e-1': () => jsonResponse({ ...DELETED, evaluation: 'DONE' }),
      });

      const result = await deleteEntry();

      expect(within(result).queryByTestId('usage-notice')).toBeNull();
    });

    it('AWS（DEFERRED）: 修正の後に、「ステータスへの反映には、数分かかります」と示す', async () => {
      renderApp('/data-entry/list', {
        ...listRoutes(),
        'PUT /manual-entries/e-1': () => jsonResponse({ ...SAVED, evaluation: 'DEFERRED' }),
      });

      const result = await updateEntry();

      const lead = within(result).getByTestId('entry-lead').textContent;
      expect(lead).toContain('入力内容を修正しました');
      expect(lead).toContain('ステータスへの反映には、数分かかります');
      expect(within(result).getByTestId('related-durability')).toBeDefined();
    });

    it('ローカル（DONE）: 削除の後に、「削除しました」と、評価を更新した旨・関連する観点のステータスを示す', async () => {
      renderApp('/data-entry/list', {
        ...listRoutes(),
        'DELETE /manual-entries/e-1': () => jsonResponse({ ...DELETED, evaluation: 'DONE' }),
      });

      const result = await deleteEntry();

      expect(resultTitle()).toBe('削除しました');
      expect(within(result).getByTestId('entry-lead').textContent).toBe(
        '入力内容を削除し、評価を更新しました。関連する観点の現在のステータスです。',
      );
      expect(within(result).getByTestId('related-durability').textContent).toContain('耐久性');
    });

    it('AWS（DEFERRED）: 削除の後に、「ステータスへの反映には、数分かかります」と示す', async () => {
      renderApp('/data-entry/list', {
        ...listRoutes(),
        'DELETE /manual-entries/e-1': () => jsonResponse({ ...DELETED, evaluation: 'DEFERRED' }),
      });

      const result = await deleteEntry();

      const lead = within(result).getByTestId('entry-lead').textContent;
      expect(lead).toContain('入力内容を削除しました');
      expect(lead).toContain('ステータスへの反映には、数分かかります');
    });

    it('関連する観点がなければ、その旨を示す。次の「削除」を押すと、結果は消える', async () => {
      renderApp('/data-entry/list', {
        ...listRoutes(),
        'PUT /manual-entries/e-1': () => jsonResponse({ ...SAVED, viewpointStatuses: [] }),
      });

      const result = await updateEntry();

      expect(within(result).getByText('関連する観点の評価は、まだありません。')).toBeDefined();

      fireEvent.click(screen.getByRole('button', { name: '削除' }));
      expect(screen.queryByTestId('entries-notice')).toBeNull();
    });
  });

  it('削除: 確認のダイアログを表示し、確定すると、削除の API を呼んで、一覧を読み直す。キャンセルなら、何もしない', async () => {
    const { calls } = renderApp('/data-entry/list', {
      ...listRoutes(),
      'DELETE /manual-entries/e-1': () => jsonResponse(DELETED),
    });
    fireEvent.click(await screen.findByRole('button', { name: '削除' }));
    const dialog = await screen.findByTestId('confirm-dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'キャンセル' }));
    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
    expect(callsOf(calls, 'DELETE', '/manual-entries/e-1')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: '削除' }));
    fireEvent.click(
      within(await screen.findByTestId('confirm-dialog')).getByRole('button', { name: '削除' }),
    );

    await screen.findByTestId('entries-notice');
    expect(resultTitle()).toBe('削除しました');
    expect(callsOf(calls, 'DELETE', '/manual-entries/e-1')).toHaveLength(1);
  });

  it('SC-07 の修正・削除の結果（entries-notice）は、role="status"・表示されたときに画面内へスクロールする', async () => {
    const scroll = stubScrollIntoView();
    renderApp('/data-entry/list', {
      'GET /manual-entries': () => jsonResponse({ items: [manualEntry()], nextCursor: null }),
      'PUT /manual-entries/e-1': () => jsonResponse(SAVED),
      'DELETE /manual-entries/e-1': () => jsonResponse(DELETED),
    });
    fireEvent.click(await screen.findByRole('button', { name: '修正' }));
    const edit = await screen.findByTestId('entry-edit');
    fireEvent.click(within(edit).getByRole('button', { name: '保存' }));

    const updated = await screen.findByTestId('entries-notice');

    expect(updated.getAttribute('role')).toBe('status');
    expect(resultTitle()).toBe('修正しました');
    expect(scroll.mock.contexts).toContain(updated);
    const afterUpdate = scroll.mock.calls.length;

    fireEvent.click(await screen.findByRole('button', { name: '削除' }));
    fireEvent.click(
      within(await screen.findByTestId('confirm-dialog')).getByRole('button', { name: '削除' }),
    );

    await waitFor(() => {
      expect(resultTitle()).toBe('削除しました');
    });
    expect(scroll.mock.calls.length).toBeGreaterThan(afterUpdate);
    expect(scroll.mock.contexts.at(-1)).toBe(screen.getByTestId('entries-notice'));
  });

  it('削除の確認は、対象（計測日時・設備名・項目と値）を示し、元に戻す操作がないこと（変更履歴には残ること）を明記する（SC-07-5）', async () => {
    renderApp('/data-entry/list', listRoutes([manualEntry()]));

    fireEvent.click(await screen.findByRole('button', { name: '削除' }));

    const dialog = await screen.findByTestId('confirm-dialog');
    expect(confirmDetailsOf(dialog)).toEqual({
      計測日時: '2026/10/09 11:00:00',
      設備: '収穫ロボット1',
      項目: '故障回数: 2回、復旧に要した時間: 90分',
    });
    expect(dialog.textContent).toContain('一覧と集計の対象から外れます');
    expect(dialog.textContent).toContain('元に戻す操作はありません（変更履歴には残ります）');
    expect(dialog.textContent).not.toContain('論理削除');
    expect(confirmNotesOf(dialog)).toEqual([]);
  });

  it('削除の確認の設備は、設備の階層にないときは、設備IDで示す。複数の行から開いても、押した行の対象を示す', async () => {
    renderApp(
      '/data-entry/list',
      listRoutes([
        manualEntry(),
        manualEntry({
          entryId: 'e-2',
          equipmentId: 'ROBOT-99' as never,
          observedAt: '2026-10-10T03:30:00.000Z',
          items: { unknownItem: 5 },
        }),
      ]),
    );

    fireEvent.click(at(await screen.findAllByRole('button', { name: '削除' }), 1));

    expect(confirmDetailsOf(await screen.findByTestId('confirm-dialog'))).toEqual({
      計測日時: '2026/10/10 12:30:00',
      設備: 'ROBOT-99',
      項目: 'unknownItem: 5',
    });
  });

  it('削除に失敗した場合は、エラーを表示し、ダイアログを閉じる', async () => {
    renderApp('/data-entry/list', {
      ...listRoutes(),
      'DELETE /manual-entries/e-1': () => errorBody(404, 'NOT_FOUND', 'データが見つかりません'),
    });
    fireEvent.click(await screen.findByRole('button', { name: '削除' }));
    fireEvent.click(
      within(await screen.findByTestId('confirm-dialog')).getByRole('button', { name: '削除' }),
    );

    expect((await screen.findByRole('alert')).textContent).toBe('データが見つかりません');
    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
  });

  it('一覧の取得に失敗した場合は、エラーを表示し、再読み込みできる', async () => {
    let failing = true;
    renderApp('/data-entry/list', {
      'GET /manual-entries': () =>
        failing
          ? errorBody(500, 'INTERNAL_ERROR', '取得できません')
          : jsonResponse({ items: [manualEntry()], nextCursor: null }),
    });
    expect((await screen.findByRole('alert')).textContent).toContain('取得できません');
    failing = false;
    fireEvent.click(screen.getByRole('button', { name: '再読み込み' }));
    expect(await screen.findAllByTestId('entry-row')).toHaveLength(1);
  });
});

const AUDIT_ENTRY = {
  auditId: 'a-1',
  occurredAt: '2026-10-09T02:00:00.000Z',
  operation: 'UPDATE',
  targetType: 'manual-entry',
  targetId: 'e-1',
  actor: 'worker-1',
  before: { items: { failureCount: 1, note: 'テキスト' } },
  after: { items: { failureCount: 2, unknownItem: 'x' } },
};

describe('変更履歴（UC-18。SC-08）', () => {
  it('権限（audit:read）がなければ、その旨を示し、API は呼ばない', async () => {
    const { calls } = renderApp(
      '/data-entry/history',
      {},
      { login: loginWith(['manual-entry:write']) },
    );
    expect((await screen.findByTestId('permission-notice')).textContent).toBe(
      '変更履歴を参照する権限がありません。',
    );
    expect(callsOf(calls, 'GET', '/audit-logs')).toHaveLength(0);
  });

  it('画面上部に、ほかの画面へのリンク（入力済みのデータへ戻る）を置かない', async () => {
    renderApp('/data-entry/history', {
      'GET /audit-logs': () => jsonResponse({ items: [], nextCursor: null }),
    });
    await screen.findByRole('heading', { name: '変更履歴' });

    const head = document.querySelector<HTMLElement>('.entry-history-page .page-head');
    expect(head?.querySelectorAll('a').length).toBe(0);
    expect(head?.querySelector('.page-meta')).toBeNull();
    expect(screen.queryByRole('link', { name: '入力済みデータへ戻る' })).toBeNull();
  });

  it('「内容を表示」（開閉の見出し）は、マウスカーソルがポインターになる（ほかの開閉の見出しと同じ）', () => {
    const css = readFileSync('src/frontend/styles/app.css', 'utf8');
    const start = css.indexOf('summary {');

    expect(start).toBeGreaterThanOrEqual(0);
    expect(css.slice(start, css.indexOf('}', start))).toContain('cursor: pointer');
  });

  it('履歴を、日時・操作種別・対象・変更者・変更前後の値で表示する。手動入力は、項目と値、その他は内容を開いて確認する', async () => {
    renderApp('/data-entry/history', {
      'GET /audit-logs': () =>
        jsonResponse({
          items: [
            AUDIT_ENTRY,
            {
              ...AUDIT_ENTRY,
              auditId: 'a-2',
              operation: 'CREATE',
              targetType: 'equipment',
              targetId: 'ROBOT-01',
              before: undefined,
              after: { name: '収穫ロボット1' },
            },
            {
              ...AUDIT_ENTRY,
              auditId: 'a-3',
              operation: 'DELETE',
              targetType: 'something-new',
              before: { items: 'not-object' },
              after: undefined,
            },
          ],
          nextCursor: null,
        }),
    });

    const rows = await screen.findAllByTestId('audit-row');

    expect(rows).toHaveLength(3);
    expect(rows[0]?.textContent).toContain('編集');
    expect(rows[0]?.textContent).toContain('手動入力');
    expect(rows[0]?.textContent).toContain('故障回数: 1回');
    expect(rows[0]?.textContent).toContain('故障回数: 2回');
    expect(rows[0]?.textContent).toContain('unknownItem: x');
    expect(rows[1]?.textContent).toContain('登録');
    expect(rows[1]?.textContent).toContain('設備');
    expect(rows[1]?.textContent).toContain('内容を表示');
    expect(rows[1]?.querySelector('.audit-field')?.textContent).toContain('名称: 収穫ロボット1');
    expect(rows[1]?.querySelector('pre')).toBeNull();
    expect(rows[1]?.querySelectorAll('td')[4]?.textContent).toBe('—');
    expect(rows[2]?.textContent).toContain('削除');
    expect(rows[2]?.textContent).toContain('something-new');
  });

  it('変更者は、「ユーザー名（ID）」で表示する。ユーザー名がなければ（削除済みの利用者）、ID だけを表示する（SC-07-7）', async () => {
    renderApp('/data-entry/history', {
      'GET /audit-logs': () =>
        jsonResponse({
          items: [
            { ...AUDIT_ENTRY, actorName: '作業者1' },
            { ...AUDIT_ENTRY, auditId: 'a-2', actor: 'gone-user' },
          ],
          nextCursor: null,
        }),
    });

    const rows = await screen.findAllByTestId('audit-row');

    expect(rows[0]?.querySelectorAll('td')[3]?.textContent).toBe('作業者1（worker-1）');
    expect(rows[1]?.querySelectorAll('td')[3]?.textContent).toBe('gone-user');
  });

  describe('変更者の絞り込み（ユーザーの一覧から選ぶ）', () => {
    const USER_LIST = {
      items: [
        { userId: 'worker-1', userName: '作業者1', role: 'worker' },
        { userId: 'worker-2', userName: '作業者2', role: 'worker' },
      ],
      roles: [{ roleId: 'worker', name: '農作業者' }],
    };
    const handlers = {
      'GET /audit-logs': () => jsonResponse({ items: [AUDIT_ENTRY], nextCursor: null }),
      'GET /users': () => jsonResponse(USER_LIST),
    };

    it('ユーザーの一覧を読める権限（user:manage）があれば、「すべて」と「ユーザー名（ID）」の選択肢から選ぶ。選ぶと、その ID で絞り込む', async () => {
      const { calls } = renderApp('/data-entry/history', handlers);
      await screen.findAllByTestId('audit-row');
      const panel = screen.getByRole('region', { name: '検索' });

      const select = await within(panel).findByRole('combobox', { name: '変更者' });
      expect(
        within(select)
          .getAllByRole('option')
          .map((option) => option.textContent),
      ).toEqual(['すべて', '作業者1（worker-1）', '作業者2（worker-2）']);
      fireEvent.change(select, { target: { value: 'worker-2' } });

      await waitFor(() => {
        expect(callsOf(calls, 'GET', '/audit-logs').at(-1)?.query.get('actor')).toBe('worker-2');
      });
      fireEvent.change(select, { target: { value: '' } });
      await waitFor(() => {
        expect(callsOf(calls, 'GET', '/audit-logs').at(-1)?.query.get('actor')).toBeNull();
      });
    });

    it('一覧にない ID（削除済みの利用者。URL で指定）で絞り込んでいるときも、その ID を選択肢に残す', async () => {
      renderApp('/data-entry/history?actor=gone-user', handlers);
      const select = await screen.findByRole('combobox', { name: '変更者' });

      expect((select as HTMLSelectElement).value).toBe('gone-user');
    });

    it('ユーザーの一覧を読める権限がなければ、一覧は読まず、ID の入力欄のまま', async () => {
      const { calls } = renderApp('/data-entry/history', handlers, {
        login: loginWith(['audit:read']),
      });
      await screen.findAllByTestId('audit-row');

      expect(screen.getByRole('textbox', { name: '変更者' })).toBeTruthy();
      expect(callsOf(calls, 'GET', '/users')).toHaveLength(0);
    });
  });

  it('手動入力の履歴は、項目の値のほかに、計測日時・設備・カテゴリ・備考を示す（備考が空・カテゴリが未知でも表示できる）', async () => {
    renderApp('/data-entry/history', {
      'GET /audit-logs': () =>
        jsonResponse({
          items: [
            {
              ...AUDIT_ENTRY,
              before: {
                items: { failureCount: 1 },
                observedAt: '2026-10-09T02:00:00.000Z',
                equipmentId: 'ROBOT-01',
                category: 'FAILURE',
                note: '修正前の備考',
              },
              after: {
                items: { failureCount: 1 },
                observedAt: '2026-10-09T03:00:00.000Z',
                equipmentId: 'ROBOT-02',
                category: 'new-category',
                note: '',
              },
            },
          ],
          nextCursor: null,
        }),
    });

    const row = (await screen.findAllByTestId('audit-row'))[0];

    const [before, after] = Array.from(row?.querySelectorAll('td') ?? []).slice(4);
    expect(before?.textContent).toContain('計測日時');
    expect(before?.textContent).toContain('2026/10/09 11:00:00');
    expect(before?.textContent).toContain('ROBOT-01');
    expect(before?.textContent).toContain('故障情報');
    expect(before?.textContent).toContain('修正前の備考');
    expect(after?.textContent).toContain('2026/10/09 12:00:00');
    expect(after?.textContent).toContain('ROBOT-02');
    expect(after?.textContent).toContain('new-category');
    // 備考が空になった（なくなった項目）: 変更後は、備考を「なし」の印で示し、空の値は示さない（SC-08-5）
    expect(after?.textContent).toContain('備考なし');
    expect(after?.textContent).not.toContain('修正前の備考');
  });

  it('条件（操作種別・対象・変更者・期間・並べ替え）は、API のクエリに反映する。不正なクエリの値は、無視する', async () => {
    const { calls } = renderApp('/data-entry/history?operation=BAD&targetType=BAD', {
      'GET /audit-logs': () => jsonResponse({ items: [AUDIT_ENTRY], nextCursor: null }),
    });
    await screen.findAllByTestId('audit-row');
    expect(callsOf(calls, 'GET', '/audit-logs')[0]?.query.get('operation')).toBeNull();
    const panel = screen.getByRole('region', { name: '検索' });

    fireEvent.change(within(panel).getByLabelText('操作種別'), { target: { value: 'UPDATE' } });
    fireEvent.change(within(panel).getByLabelText('対象'), { target: { value: 'manual-entry' } });
    fireEvent.change(within(panel).getByLabelText('変更者'), { target: { value: ' worker-1 ' } });
    fireEvent.change(within(panel).getByLabelText('期間（開始日）'), {
      target: { value: '2026-10-01' },
    });
    fireEvent.change(within(panel).getByLabelText('期間（終了日）'), {
      target: { value: '2026-10-09' },
    });
    fireEvent.change(within(panel).getByLabelText('並べ替え'), { target: { value: 'asc' } });

    await waitFor(() => {
      const last = callsOf(calls, 'GET', '/audit-logs').at(-1)?.query;
      expect(last?.get('operation')).toBe('UPDATE');
      expect(last?.get('targetType')).toBe('manual-entry');
      expect(last?.get('actor')).toBe('worker-1');
      expect(last?.get('from')).toBe('2026-09-30T15:00:00.000Z');
      expect(last?.get('to')).toBe('2026-10-09T14:59:59.999Z');
      expect(last?.get('direction')).toBe('asc');
    });
  });

  it('履歴がなければ、その旨を示す。取得に失敗したら、エラーを表示する', async () => {
    renderApp('/data-entry/history', {
      'GET /audit-logs': () => jsonResponse({ items: [], nextCursor: null }),
    });
    expect((await screen.findByTestId('audit-empty')).textContent).toBe(
      '該当する履歴はありません。',
    );
  });

  it('取得に失敗したら、エラーを表示する', async () => {
    renderApp('/data-entry/history', {
      'GET /audit-logs': () => errorBody(500, 'INTERNAL_ERROR', '取得できません'),
    });
    expect((await screen.findByRole('alert')).textContent).toContain('取得できません');
  });

  it('ページ分割: 次へ・前へで移動する', async () => {
    const { calls } = renderApp('/data-entry/history', {
      'GET /audit-logs': (request) =>
        jsonResponse({
          items: [AUDIT_ENTRY],
          nextCursor: request.query.get('cursor') === null ? 'c-2' : null,
        }),
    });
    await screen.findAllByTestId('audit-row');
    fireEvent.click(screen.getByRole('button', { name: '次へ' }));
    await waitFor(() => {
      expect(screen.getByTestId('pager-page').textContent).toBe('2');
    });
    expect(callsOf(calls, 'GET', '/audit-logs').at(-1)?.query.get('cursor')).toBe('c-2');
    fireEvent.click(screen.getByRole('button', { name: '前へ' }));
    await waitFor(() => {
      expect(screen.getByTestId('pager-page').textContent).toBe('1');
    });
  });
});

describe('入力済みデータ・変更履歴の表の、狭い幅のカード（SC-07・SC-08）', () => {
  it('入力済みデータ（SC-07）: 各セルが、同じ列の見出しを、カードの項目名（data-label）として持つ', async () => {
    renderApp('/data-entry/list', listRoutes());
    await screen.findAllByTestId('entry-row');

    expectCardLabels();
  });

  it('変更履歴（SC-08）: 各セルが、同じ列の見出しを、カードの項目名（data-label）として持つ', async () => {
    renderApp('/data-entry/history', {
      'GET /audit-logs': () => jsonResponse({ items: [AUDIT_ENTRY], nextCursor: null }),
    });
    await screen.findAllByTestId('audit-row');

    expectCardLabels();
  });
});

describe('データ入力: カテゴリは、対象の設備の種別に合うものだけ選べる', () => {
  function categoryOptions(container: HTMLElement = entryForm()): string[] {
    return within(within(container).getByLabelText('カテゴリ', { exact: false }))
      .getAllByRole('option')
      .map((option) => option.textContent)
      .filter((text) => text !== '選択してください');
  }

  /** 「すべて」を除く、カテゴリの選択肢。 */
  function specificCategoryOptions(): string[] {
    return categoryOptions().filter((text) => text !== 'すべて');
  }

  it('対象の設備を選ぶまでは、カテゴリを選べない（選択欄は無効）。先に設備を選ぶ旨を案内する', async () => {
    renderApp('/data-entry');
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: '' } });

    expect((field('カテゴリ') as HTMLSelectElement).disabled).toBe(true);
    expect(categoryOptions()).toEqual([]);
    expect(
      within(entryForm()).getByText(
        '先に、対象の設備を選んでください（設備に合うカテゴリだけ選べます）。',
      ),
    ).toBeDefined();

    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    expect((field('カテゴリ') as HTMLSelectElement).disabled).toBe(false);
  });

  it.each([
    ['ハウス', 'HOUSE-01', ['すべて', '満足度情報']],
    [
      'ロボット',
      'ROBOT-01',
      [
        'すべて',
        '操作情報',
        '収穫情報',
        '稼働情報',
        'ステータス',
        '安全情報',
        'コスト情報',
        '故障情報',
      ],
    ],
    ['環境センサー', 'SENSOR-01', ['すべて', '環境情報']],
  ])('%s を選ぶと、選べるカテゴリは、その種別のものだけ', async (_name, equipmentId, expected) => {
    renderApp('/data-entry');
    await screen.findByRole('button', { name: '保存する' });

    fireEvent.change(field('対象の設備'), { target: { value: equipmentId } });

    expect(categoryOptions()).toEqual(expected);
  });

  it('対象の設備を変えて、選んでいたカテゴリが選べなくなるときは、カテゴリを「すべて」に戻し、入力した値を空にして、その旨を案内する', async () => {
    renderApp('/data-entry');
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'FAILURE' } });
    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: '3' } });

    fireEvent.change(field('対象の設備'), { target: { value: 'SENSOR-01' } });

    expect((field('カテゴリ') as HTMLSelectElement).value).toBe('ALL');
    expect(screen.getByTestId('entry-category-ENVIRONMENT')).toBeDefined();
    expect(
      within(entryForm()).getByText(/カテゴリを「すべて」に戻し、入力値を空にしました/),
    ).toBeDefined();
    // 案内は、カテゴリを選ぶと消え、入力した値は、戻らない
    fireEvent.change(field('カテゴリ'), { target: { value: 'ENVIRONMENT' } });
    expect(within(entryForm()).queryByText(/入力値を空にしました/)).toBeNull();
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'FAILURE' } });
    expect(screen.getByLabelText<HTMLInputElement>('故障回数（回）').value).toBe('');
  });

  it('設備を選び直さずに、同じ種別のままなら、カテゴリと入力した値を、そのまま残す', async () => {
    renderApp('/data-entry');
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'FAILURE' } });
    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: '3' } });

    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });

    expect((field('カテゴリ') as HTMLSelectElement).value).toBe('FAILURE');
    expect(screen.getByLabelText<HTMLInputElement>('故障回数（回）').value).toBe('3');
    expect(within(entryForm()).queryByText(/入力値を空にしました/)).toBeNull();
  });

  it('記憶に、設備に合わないカテゴリ（以前の保存）が残っていても、カテゴリは「すべて」にする', async () => {
    window.localStorage.setItem(
      'smart-farm:last-entry-target',
      JSON.stringify({ equipmentId: 'HOUSE-01', category: 'FAILURE' }),
    );
    renderApp('/data-entry');
    await screen.findByRole('button', { name: '保存する' });

    expect((field('対象の設備') as HTMLSelectElement).value).toBe('HOUSE-01');
    expect((field('カテゴリ') as HTMLSelectElement).value).toBe('ALL');
    expect(specificCategoryOptions()).toEqual(['満足度情報']);
  });

  it('修正: 以前の入力（ハウスの故障情報）は、そのカテゴリのまま修正できる。対象を、合わない種別へ変えると、カテゴリを空にする', async () => {
    renderApp(
      '/data-entry/list',
      listRoutes([manualEntry({ equipmentId: toEquipmentId('HOUSE-01') })]),
    );
    fireEvent.click(await screen.findByRole('button', { name: '修正' }));
    const edit = await screen.findByTestId('entry-edit');
    const category = within(edit).getByLabelText<HTMLSelectElement>('カテゴリ', { exact: false });
    const equipment = within(edit).getByLabelText<HTMLSelectElement>('対象の設備', {
      exact: false,
    });

    expect(category.value).toBe('FAILURE');
    expect(categoryOptions(edit)).toEqual(['満足度情報', '故障情報']);

    fireEvent.change(equipment, { target: { value: 'SENSOR-01' } });

    expect(category.value).toBe('');
    expect(categoryOptions(edit)).toEqual(['環境情報']);
  });
});

describe('データ入力: 数値の項目の、スライダー', () => {
  async function openFailure(): Promise<void> {
    renderApp('/data-entry');
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'FAILURE' } });
  }

  function slider(name: string): HTMLInputElement {
    return within(screen.getByTestId('entry-items')).getByRole<HTMLInputElement>('slider', {
      name,
    });
  }

  it('数値の項目ごとに、スライダーと数値の欄を並べ、範囲の目安（単位つき）を示す。入力できる値の説明（ヒント）は、そのまま', async () => {
    await openFailure();

    const count = slider('故障回数のスライダー');
    expect([count.min, count.max, count.step]).toEqual(['0', '1000', '1']);
    const minutes = slider('復旧に要した時間のスライダー');
    expect([minutes.min, minutes.max, minutes.step]).toEqual(['0', '1440', '1']);
    const metas = within(screen.getByTestId('entry-items')).getAllByTestId('entry-slider-meta');
    expect(metas.map((meta) => meta.textContent)).toEqual(['範囲: 0〜1000回', '範囲: 0〜1440分']);
    expect(screen.getByText('0以上の整数')).toBeDefined();
    // 数値の欄は、これまでどおり、ラベル（単位つき）で 1 つだけ見つかる
    expect(screen.getByLabelText<HTMLInputElement>('故障回数（回）').value).toBe('');
  });

  it('スライダーを動かすと、数値の欄が連動し、保存では、その値を数値で送る', async () => {
    const { calls } = renderApp('/data-entry', {
      'POST /manual-entries': () => jsonResponse(SAVED, 201),
    });
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'FAILURE' } });
    fireEvent.change(field('計測日時'), { target: { value: '2026-10-09T11:00' } });

    fireEvent.change(slider('故障回数のスライダー'), { target: { value: '7' } });
    fireEvent.change(slider('復旧に要した時間のスライダー'), { target: { value: '90' } });

    expect(screen.getByLabelText<HTMLInputElement>('故障回数（回）').value).toBe('7');
    expect(screen.getByLabelText<HTMLInputElement>('復旧に要した時間（分）').value).toBe('90');
    fireEvent.click(screen.getByRole('button', { name: '保存する' }));
    await screen.findByTestId('entry-result');
    expect(
      (callsOf(calls, 'POST', '/manual-entries')[0]?.body as { items: unknown }).items,
    ).toEqual({ failureCount: 7, recoveryMinutes: 90 });
  });

  it('数値の欄に入力すると、スライダーが連動する（全角の数字も読む）。読めない間は、最小の位置で、「未入力」と読み上げる', async () => {
    await openFailure();
    const input = screen.getByLabelText<HTMLInputElement>('故障回数（回）');

    fireEvent.change(input, { target: { value: '12' } });
    expect(slider('故障回数のスライダー').value).toBe('12');
    expect(slider('故障回数のスライダー').getAttribute('aria-valuetext')).toBe('12回');

    fireEvent.change(input, { target: { value: '１５' } });
    expect(slider('故障回数のスライダー').value).toBe('15');

    fireEvent.change(input, { target: { value: 'abc' } });
    expect(slider('故障回数のスライダー').value).toBe('0');
    fireEvent.change(input, { target: { value: '' } });
    expect(slider('故障回数のスライダー').getAttribute('aria-valuetext')).toBe('未入力');
  });

  it('目安の範囲を超える値は、欄に入力でき、スライダーの範囲が広がる。ただし、保存できる上限（湿度 100）は、超えない', async () => {
    renderApp('/data-entry');
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'SENSOR-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'ENVIRONMENT' } });

    fireEvent.change(screen.getByLabelText('温度（℃）'), { target: { value: '70' } });
    fireEvent.change(screen.getByLabelText('湿度（%）'), { target: { value: '150' } });

    expect(slider('温度のスライダー').max).toBe('70');
    expect(slider('湿度のスライダー').max).toBe('100');
    expect(slider('湿度のスライダー').value).toBe('100');
  });

  it('ステータスコード（選択）と、満足度（スター）には、スライダーを出さない', async () => {
    renderApp('/data-entry');
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'STATUS' } });
    expect(within(screen.getByTestId('entry-items')).queryAllByRole('slider')).toHaveLength(0);

    fireEvent.change(field('対象の設備'), { target: { value: 'HOUSE-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'SATISFACTION' } });
    expect(within(screen.getByTestId('entry-items')).queryAllByRole('slider')).toHaveLength(0);
  });

  it('満足度の 9 観点は、広い幅で 3 つずつ並べるための枠（satisfaction-grid-frame）に入れる。数値の項目には、この枠を使わない', async () => {
    renderApp('/data-entry');
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'HOUSE-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'SATISFACTION' } });

    const frame = document.querySelector('.satisfaction-grid-frame');
    expect(frame?.querySelectorAll('[role="radiogroup"]')).toHaveLength(9);

    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'FAILURE' } });
    expect(document.querySelector('.satisfaction-grid-frame')).toBeNull();
  });
});

describe('データ入力: カテゴリ「すべて」（一括入力）', () => {
  /** 保存の応答（カテゴリごとに、関連する観点が違う。耐久性は、複数のカテゴリで重なる）。 */
  function savedFor(category: string, viewpointIds: readonly string[]): Record<string, unknown> {
    return {
      entry: manualEntry({ category: category as 'FAILURE' }),
      viewpointStatuses: viewpointIds.map((viewpointId) => ({
        viewpointId,
        name: viewpointId === 'durability' ? '耐久性' : 'メンテナンス性',
        status: 'CAUTION',
        current: null,
        period: 'CAUTION',
      })),
    };
  }

  function bodyOf(call: { readonly body?: unknown } | undefined): Record<string, unknown> {
    return (call?.body ?? {}) as Record<string, unknown>;
  }

  async function openRobot(routes: Routes = {}): Promise<ReturnType<typeof renderApp>> {
    const rendered = renderApp('/data-entry', routes);
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('計測日時'), { target: { value: '2026-10-09T11:00' } });
    return rendered;
  }

  function sections(): (string | null)[] {
    return Array.from(
      screen.getByTestId('entry-items').querySelectorAll('fieldset.entry-items > legend'),
    ).map((legend) => legend.textContent);
  }

  it('設備を選ぶと、カテゴリの既定は「すべて」。「選択してください」は、設備を選ぶまでの表示だけ', async () => {
    renderApp('/data-entry');
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: '' } });
    expect((field('カテゴリ') as HTMLSelectElement).value).toBe('');

    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    const select = field('カテゴリ') as HTMLSelectElement;
    expect(select.value).toBe('ALL');
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).not.toContain('選択してください');
  });

  it.each([
    ['ハウス', 'HOUSE-01', ['満足度情報']],
    [
      'ロボット',
      'ROBOT-01',
      ['操作情報', '収穫情報', '稼働情報', 'ステータス', '安全情報', 'コスト情報', '故障情報'],
    ],
    ['環境センサー', 'SENSOR-01', ['環境情報']],
  ])(
    '%s の「すべて」は、その種別のすべてのカテゴリを、区画（見出し）に分けて示す',
    async (_name, equipmentId, expected) => {
      renderApp('/data-entry');
      await screen.findByRole('button', { name: '保存する' });
      fireEvent.change(field('対象の設備'), { target: { value: equipmentId } });

      expect(sections()).toEqual(expected);
    },
  );

  it('ロボットの「すべて」: 入力のあるカテゴリだけ、同じ計測日時で、順に保存する（入力のないカテゴリは送らない）。備考は、各記録に同じものを付ける', async () => {
    const { calls } = await openRobot({
      'POST /manual-entries': () => jsonResponse(savedFor('FAILURE', ['durability']), 201),
    });
    fireEvent.change(screen.getByLabelText('操作時間（分）'), { target: { value: '30' } });
    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: '2' } });
    fireEvent.change(field('備考'), { target: { value: '午前の作業' } });

    fireEvent.click(screen.getByRole('button', { name: '保存する' }));

    await screen.findByTestId('entry-result');
    const posts = callsOf(calls, 'POST', '/manual-entries').map(bodyOf);
    expect(posts).toEqual([
      {
        equipmentId: 'ROBOT-01',
        category: 'OPERABILITY',
        observedAt: '2026-10-09T02:00:00.000Z',
        items: { operationMinutes: 30 },
        note: '午前の作業',
      },
      {
        equipmentId: 'ROBOT-01',
        category: 'FAILURE',
        observedAt: '2026-10-09T02:00:00.000Z',
        items: { failureCount: 2 },
        note: '午前の作業',
      },
    ]);
    // すべて成功: フォームを空にして、設備・「すべて」を引き継ぐ
    expect(screen.getByLabelText<HTMLInputElement>('故障回数（回）').value).toBe('');
    expect((field('備考') as HTMLTextAreaElement).value).toBe('');
    expect((field('カテゴリ') as HTMLSelectElement).value).toBe('ALL');
    expect(
      JSON.parse(window.localStorage.getItem('smart-farm:last-entry-target') ?? 'null'),
    ).toEqual({ equipmentId: 'ROBOT-01' });
  });

  it('保存後の関連する観点のステータスは、カテゴリごとの応答を、重複を 1 つにして、まとめて示す', async () => {
    let attempt = 0;
    await openRobot({
      'POST /manual-entries': () => {
        attempt += 1;
        return jsonResponse(
          attempt === 1
            ? savedFor('OPERABILITY', ['durability'])
            : savedFor('FAILURE', ['durability', 'maintainability']),
          201,
        );
      },
    });
    fireEvent.change(screen.getByLabelText('操作時間（分）'), { target: { value: '30' } });
    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: '保存する' }));

    const result = await screen.findByTestId('entry-result');
    expect(within(result).getAllByTestId('related-durability')).toHaveLength(1);
    expect(within(result).getByTestId('related-maintainability')).toBeDefined();
  });

  it('ハウスの「すべて」: 満足度情報を、9観点そろえて保存する。一部だけの入力は、保存しない', async () => {
    const { calls } = renderApp('/data-entry', {
      'POST /manual-entries': () => jsonResponse(savedFor('SATISFACTION', ['durability']), 201),
    });
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'HOUSE-01' } });
    fireEvent.change(field('計測日時'), { target: { value: '2026-10-09T11:00' } });
    pickStars(entryForm(), '収穫精度', 4);

    fireEvent.click(screen.getByRole('button', { name: '保存する' }));
    expect(await screen.findByText('満足度（操作性）を選択してください。')).toBeDefined();
    expect(callsOf(calls, 'POST', '/manual-entries')).toHaveLength(0);

    for (const label of SATISFACTION_LABELS) {
      pickStars(entryForm(), label, 3);
    }
    fireEvent.click(screen.getByRole('button', { name: '保存する' }));
    await screen.findByTestId('entry-result');
    const posts = callsOf(calls, 'POST', '/manual-entries').map(bodyOf);
    expect(posts).toHaveLength(1);
    expect(posts[0]?.category).toBe('SATISFACTION');
    expect(Object.keys(posts[0]?.items as object)).toHaveLength(9);
  }, 20_000);

  it('環境センサーの「すべて」: 環境情報を保存する', async () => {
    const { calls } = renderApp('/data-entry', {
      'POST /manual-entries': () => jsonResponse(savedFor('ENVIRONMENT', ['durability']), 201),
    });
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'SENSOR-01' } });
    fireEvent.change(screen.getByLabelText('温度（℃）'), { target: { value: '21.5' } });
    fireEvent.click(screen.getByRole('button', { name: '保存する' }));

    await screen.findByTestId('entry-result');
    const posts = callsOf(calls, 'POST', '/manual-entries').map(bodyOf);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      category: 'ENVIRONMENT',
      items: { temperatureCelsius: 21.5 },
    });
  });

  it('送る前に、全カテゴリを検証する。1 つでも不正なら、何も送らず、項目ごとにエラーを示す', async () => {
    const { calls } = await openRobot({
      'POST /manual-entries': () => jsonResponse(savedFor('FAILURE', ['durability']), 201),
    });
    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('操作時間（分）'), { target: { value: '-1' } });

    fireEvent.click(screen.getByRole('button', { name: '保存する' }));

    expect(await screen.findByText(/操作時間は0以上の数値で指定してください/)).toBeDefined();
    expect(callsOf(calls, 'POST', '/manual-entries')).toHaveLength(0);
    // 入力した値は、残る
    expect(screen.getByLabelText<HTMLInputElement>('故障回数（回）').value).toBe('2');
  });

  it('どのカテゴリにも入力がなければ、保存しない（1つ以上の項目を入力する旨のエラー）', async () => {
    const { calls } = await openRobot();

    fireEvent.click(screen.getByRole('button', { name: '保存する' }));

    expect(await screen.findByText('1つ以上の項目を入力してください。')).toBeDefined();
    expect(callsOf(calls, 'POST', '/manual-entries')).toHaveLength(0);
  });

  it('一部のカテゴリが失敗しても、残りも続けて送る。結果は、カテゴリごとに示し、保存済みのカテゴリは入力欄から外し、失敗したカテゴリは残して、やり直せる（保存済みは、再送しない）', async () => {
    const failing = new Set(['OPERABILITY']);
    const { calls } = await openRobot({
      'POST /manual-entries': (request) => {
        const category = bodyOf(request).category as string;
        return failing.has(category)
          ? errorBody(409, 'CONFLICT', '同じ計測日時の入力が、すでにあります', [
              { name: 'items.operationMinutes', message: '重複しています' },
            ])
          : jsonResponse(savedFor(category, ['durability']), 201);
      },
    });
    fireEvent.change(screen.getByLabelText('操作時間（分）'), { target: { value: '30' } });
    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('収穫数（個）'), { target: { value: '100' } });

    fireEvent.click(screen.getByRole('button', { name: '保存する' }));

    // 失敗した操作情報で止めず、収穫情報・故障情報も送る
    await waitFor(() => {
      expect(
        callsOf(calls, 'POST', '/manual-entries').map((call) => bodyOf(call).category),
      ).toEqual(['OPERABILITY', 'HARVEST', 'FAILURE']);
    });
    const resultList = await screen.findByTestId('bulk-result');
    expect(within(resultList).getByTestId('bulk-result-OPERABILITY').textContent).toContain(
      '保存できませんでした。理由: 同じ計測日時の入力が、すでにあります',
    );
    expect(within(resultList).getByTestId('bulk-result-HARVEST').textContent).toContain(
      '保存しました',
    );
    expect(within(resultList).getByTestId('bulk-result-FAILURE').textContent).toContain(
      '保存しました',
    );
    expect(screen.getByRole('alert').textContent).toContain('一部のカテゴリを保存できませんでした');
    // 保存済みの結果（関連する観点のステータス）は、示す
    expect(screen.getByTestId('entry-result')).toBeDefined();
    // 保存済みのカテゴリは、入力欄から外し、失敗したカテゴリだけ残す。計測日時・設備は、そのまま
    expect(sections()).toEqual(['操作情報', '稼働情報', 'ステータス', '安全情報', 'コスト情報']);
    expect(screen.getByLabelText<HTMLInputElement>('操作時間（分）').value).toBe('30');
    expect(screen.getByText('重複しています')).toBeDefined();
    expect((field('計測日時') as HTMLInputElement).value).toBe('2026-10-09T11:00');
    expect((field('対象の設備') as HTMLSelectElement).value).toBe('ROBOT-01');

    // やり直し: 失敗したカテゴリだけ送る（保存済みの 2 つは、重複になるため、送らない）
    failing.clear();
    fireEvent.click(screen.getByRole('button', { name: '保存する' }));
    await waitFor(() => {
      expect(callsOf(calls, 'POST', '/manual-entries')).toHaveLength(4);
    });
    expect(bodyOf(callsOf(calls, 'POST', '/manual-entries')[3]).category).toBe('OPERABILITY');
    // すべて成功: フォームを空にして、「すべて」の区画を、元に戻す
    await waitFor(() => {
      expect(sections()).toHaveLength(7);
    });
    expect(screen.queryByTestId('bulk-result')).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>('操作時間（分）').value).toBe('');
  });

  it('どのカテゴリも保存できなかったときは、その旨を示し、入力は、すべて残す', async () => {
    await openRobot({
      'POST /manual-entries': () => errorBody(500, 'INTERNAL_ERROR', '保存できませんでした'),
    });
    fireEvent.change(screen.getByLabelText('操作時間（分）'), { target: { value: '30' } });
    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: '2' } });

    fireEvent.click(screen.getByRole('button', { name: '保存する' }));

    expect((await screen.findByRole('alert')).textContent).toContain(
      'どのカテゴリも保存できませんでした',
    );
    expect(screen.getByLabelText<HTMLInputElement>('操作時間（分）').value).toBe('30');
    expect(screen.getByLabelText<HTMLInputElement>('故障回数（回）').value).toBe('2');
    expect(sections()).toHaveLength(7);
  });

  it('保存済みのカテゴリを入力欄から外したあと、計測日時を変えると、元の区画に戻す', async () => {
    const failing = new Set(['OPERABILITY']);
    await openRobot({
      'POST /manual-entries': (request) => {
        const category = bodyOf(request).category as string;
        return failing.has(category)
          ? errorBody(500, 'INTERNAL_ERROR', '保存できませんでした')
          : jsonResponse(savedFor(category, ['durability']), 201);
      },
    });
    fireEvent.change(screen.getByLabelText('操作時間（分）'), { target: { value: '30' } });
    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: '保存する' }));
    await screen.findByTestId('bulk-result');
    expect(sections()).toHaveLength(6);

    fireEvent.change(field('計測日時'), { target: { value: '2026-10-09T12:00' } });

    expect(sections()).toHaveLength(7);
    expect(screen.queryByTestId('bulk-result')).toBeNull();
  });

  it('カテゴリを 1 つ選ぶと、そのカテゴリの項目だけを示す（従来どおり、1 カテゴリ分を保存する）。「すべて」に戻すと、区画に分けて示す', async () => {
    const { calls } = await openRobot({
      'POST /manual-entries': () => jsonResponse(savedFor('FAILURE', ['durability']), 201),
    });
    fireEvent.change(field('カテゴリ'), { target: { value: 'FAILURE' } });
    expect(screen.queryByTestId('entry-category-FAILURE')).toBeNull();
    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: '保存する' }));
    await screen.findByTestId('entry-result');
    expect(callsOf(calls, 'POST', '/manual-entries')).toHaveLength(1);

    fireEvent.change(field('カテゴリ'), { target: { value: 'ALL' } });
    expect(sections()).toHaveLength(7);
  });
});

describe('データ入力: 1 回の作業あたりの項目（操作情報）', () => {
  it('操作情報の操作ステップ数・操作時間は、1 回の作業あたりの値を入力することを、入力欄の説明に示す（操作エラー数・ほかの項目には示さない）', async () => {
    renderApp('/data-entry');
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'OPERABILITY' } });

    const items = screen.getByTestId('entry-items');
    const note = '1 回の作業（収穫の開始から終了まで）あたりの値を入力';
    expect(within(items).getByText(`0以上の数値。${note}`)).toBeDefined();
    expect(within(items).getByText(`0以上の整数。${note}`)).toBeDefined();
    // 操作エラー数は、期間の合計。説明に添えない
    expect(within(items).getAllByText(/あたりの値を入力/)).toHaveLength(2);
    expect(within(items).getByText('0以上の整数')).toBeDefined();
  });
});

describe('データ入力: 古い計測日時（90 日より前）の確認つき保存', () => {
  const OLD_ERROR_MESSAGE = '計測日時が 90 日より前です。確認のうえ、もう一度保存してください。';
  const DIALOG_BODY =
    '計測日時（2026-10-09 11:00）は、90 日より前です。評価の期間（最大 90 日）に入らないため、ダッシュボードや観点の詳細には反映されません。このまま保存しますか。';

  function oldError(): Response {
    return errorBody(428, 'OLD_OBSERVED_AT_UNCONFIRMED', OLD_ERROR_MESSAGE);
  }

  function bodyOf(call: { readonly body?: unknown } | undefined): Record<string, unknown> {
    return (call?.body ?? {}) as Record<string, unknown>;
  }

  async function fillFailure(routes: Routes): Promise<ReturnType<typeof renderApp>> {
    const rendered = renderApp('/data-entry', routes);
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('カテゴリ'), { target: { value: 'FAILURE' } });
    fireEvent.change(field('計測日時'), { target: { value: '2026-10-09T11:00' } });
    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: '2' } });
    return rendered;
  }

  it('API が古い日時の確認を求めたら、確認のダイアログを示す（見出し・本文・2 つのボタン）。エラー表示は出さない', async () => {
    const { calls } = await fillFailure({ 'POST /manual-entries': () => oldError() });

    fireEvent.click(screen.getByRole('button', { name: '保存する' }));

    const dialog = await screen.findByTestId('confirm-dialog');
    expect(within(dialog).getByRole('heading').textContent).toBe('計測日時が古い日時です');
    expect(within(dialog).getByText(DIALOG_BODY)).toBeDefined();
    expect(within(dialog).getByRole('button', { name: '保存する' })).toBeDefined();
    expect(within(dialog).getByRole('button', { name: '入力に戻る' })).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
    // 最初の送信には、確認済みの指定を付けない
    expect(bodyOf(callsOf(calls, 'POST', '/manual-entries')[0])).not.toHaveProperty(
      'confirmOldObservedAt',
    );
  });

  it('「保存する」で、確認済みの指定（confirmOldObservedAt: true）を付けて再送する。保存できたら、結果を示し、ダイアログを閉じる', async () => {
    let attempt = 0;
    const { calls } = await fillFailure({
      'POST /manual-entries': () => {
        attempt += 1;
        return attempt === 1 ? oldError() : jsonResponse(SAVED, 201);
      },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存する' }));
    const dialog = await screen.findByTestId('confirm-dialog');

    fireEvent.click(within(dialog).getByRole('button', { name: '保存する' }));

    await screen.findByTestId('entry-result');
    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
    const posts = callsOf(calls, 'POST', '/manual-entries');
    expect(posts).toHaveLength(2);
    expect(bodyOf(posts[1])).toMatchObject({
      equipmentId: 'ROBOT-01',
      category: 'FAILURE',
      observedAt: '2026-10-09T02:00:00.000Z',
      items: { failureCount: 2 },
      confirmOldObservedAt: true,
    });
  });

  it('「入力に戻る」で、入力した内容を残したまま、フォームに戻る（再送しない）', async () => {
    const { calls } = await fillFailure({ 'POST /manual-entries': () => oldError() });
    fireEvent.click(screen.getByRole('button', { name: '保存する' }));
    const dialog = await screen.findByTestId('confirm-dialog');

    fireEvent.click(within(dialog).getByRole('button', { name: '入力に戻る' }));

    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>('故障回数（回）').value).toBe('2');
    expect((field('計測日時') as HTMLInputElement).value).toBe('2026-10-09T11:00');
    expect(callsOf(calls, 'POST', '/manual-entries')).toHaveLength(1);
    // 入力に戻ったあと、もう一度保存すると、また確認する（確認済みの指定は、持ち越さない）
    fireEvent.click(screen.getByRole('button', { name: '保存する' }));
    await screen.findByTestId('confirm-dialog');
    expect(bodyOf(callsOf(calls, 'POST', '/manual-entries')[1])).not.toHaveProperty(
      'confirmOldObservedAt',
    );
  });

  it('一括入力（すべて）: 最初の送信で確認を求められたら、ダイアログを示し、残りは送らない。「保存する」で、すべてのカテゴリに指定を付けて送る', async () => {
    let confirmed = false;
    const { calls } = renderApp('/data-entry', {
      'POST /manual-entries': (request) => {
        const body = bodyOf(request);
        if (body.confirmOldObservedAt !== true) {
          return oldError();
        }
        confirmed = true;
        return jsonResponse(
          { ...SAVED, entry: manualEntry({ category: body.category as 'FAILURE' }) },
          201,
        );
      },
    });
    await screen.findByRole('button', { name: '保存する' });
    fireEvent.change(field('対象の設備'), { target: { value: 'ROBOT-01' } });
    fireEvent.change(field('計測日時'), { target: { value: '2026-10-09T11:00' } });
    fireEvent.change(screen.getByLabelText('操作時間（分）'), { target: { value: '30' } });
    fireEvent.change(screen.getByLabelText('故障回数（回）'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: '保存する' }));

    const dialog = await screen.findByTestId('confirm-dialog');
    // 確認の前に、2 つ目以降のカテゴリを送らない。失敗の結果（カテゴリごと）も出さない
    expect(callsOf(calls, 'POST', '/manual-entries')).toHaveLength(1);
    expect(screen.queryByTestId('bulk-result')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: '保存する' }));

    await waitFor(() => {
      expect(confirmed).toBe(true);
      expect(callsOf(calls, 'POST', '/manual-entries')).toHaveLength(3);
    });
    const sent = callsOf(calls, 'POST', '/manual-entries').slice(1);
    expect(sent.map((call) => bodyOf(call).category)).toEqual(['OPERABILITY', 'FAILURE']);
    expect(sent.every((call) => bodyOf(call).confirmOldObservedAt === true)).toBe(true);
    await screen.findByTestId('entry-result');
    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
  });

  it('修正（PUT）でも、確認のダイアログを示し、「保存する」で、確認済みの指定を付けて再送する', async () => {
    const { calls } = renderApp('/data-entry/list', {
      'GET /manual-entries': () => jsonResponse({ items: [manualEntry()], nextCursor: null }),
      'PUT /manual-entries/e-1': (request) =>
        bodyOf(request).confirmOldObservedAt === true ? jsonResponse(SAVED) : oldError(),
    });
    fireEvent.click(await screen.findByRole('button', { name: '修正' }));
    const edit = await screen.findByTestId('entry-edit');
    fireEvent.change(within(edit).getByLabelText('計測日時', { exact: false }), {
      target: { value: '2026-10-09T11:00' },
    });
    fireEvent.click(within(edit).getByRole('button', { name: '保存' }));

    const dialog = await screen.findByTestId('confirm-dialog');
    expect(within(dialog).getByRole('heading').textContent).toBe('計測日時が古い日時です');
    // 入力に戻ると、修正のダイアログは開いたまま
    fireEvent.click(within(dialog).getByRole('button', { name: '入力に戻る' }));
    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
    expect(screen.getByTestId('entry-edit')).toBeDefined();
    expect(callsOf(calls, 'PUT', '/manual-entries/e-1')).toHaveLength(1);

    fireEvent.click(within(screen.getByTestId('entry-edit')).getByRole('button', { name: '保存' }));
    fireEvent.click(
      within(await screen.findByTestId('confirm-dialog')).getByRole('button', { name: '保存する' }),
    );

    await screen.findByTestId('entries-notice');
    expect(resultTitle()).toBe('修正しました');
    const puts = callsOf(calls, 'PUT', '/manual-entries/e-1');
    expect(puts).toHaveLength(3);
    expect(bodyOf(puts[2]).confirmOldObservedAt).toBe(true);
  });
});
