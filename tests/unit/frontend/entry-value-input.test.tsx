import { readFileSync } from 'node:fs';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ItemDefinition } from '../../../src/shared/constants/items.ts';
import {
  EntryValueInput,
  stepEntryValue,
} from '../../../src/frontend/components/entry-value-input.tsx';

const CONTROL = { id: 'field-1', 'aria-invalid': false, 'aria-describedby': undefined } as const;

/** 範囲の目安・最小・上限を持たない項目（定義にない項目。数値の欄だけを出す）。 */
const PLAIN_ITEM: ItemDefinition = {
  itemKey: 'unlistedItem',
  category: 'FAILURE',
  label: '定義にない項目',
  unit: '件',
  valueType: 'number',
  aggregation: 'TOTAL',
  origins: ['MANUAL'],
};

/** 範囲の目安がある項目（湿度。保存できる範囲は 0〜100）。 */
const HUMIDITY: ItemDefinition = {
  itemKey: 'humidityPercent',
  category: 'ENVIRONMENT',
  label: '湿度',
  unit: '%',
  valueType: 'number',
  min: 0,
  max: 100,
  aggregation: 'LEVEL',
  origins: ['MANUAL'],
};

/** 範囲の目安があるが、最小・上限の指定がない項目（保存できる範囲の制限なし）。 */
const OPEN_RANGE: ItemDefinition = {
  itemKey: 'failureCount',
  category: 'FAILURE',
  label: '故障回数',
  unit: '回',
  valueType: 'integer',
  aggregation: 'TOTAL',
  origins: ['MANUAL'],
};

function renderInput(item: ItemDefinition, text: string, onChange = vi.fn()) {
  render(<EntryValueInput control={CONTROL} item={item} text={text} onChange={onChange} />);
  return onChange;
}

describe('データ入力の数値の項目（EntryValueInput）', () => {
  it('範囲の目安のない項目は、数値の欄だけを出す（スライダー・範囲の表示はない）', () => {
    const onChange = renderInput(PLAIN_ITEM, '5');

    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.queryByTestId('entry-slider-meta')).toBeNull();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '6' } });
    expect(onChange).toHaveBeenCalledWith('6');
  });

  it('最小・上限のない項目は、目安の範囲のまま（保存できる範囲で、狭めない）', () => {
    renderInput(OPEN_RANGE, '3');

    const slider = screen.getByRole<HTMLInputElement>('slider');
    expect([slider.min, slider.max]).toEqual(['0', '1000']);
    expect(screen.getByTestId('entry-slider-meta').textContent).toBe('範囲: 0〜1000回');
  });

  it('保存できる範囲（最小・上限）の中に、スライダーの範囲を収める。目安を超える値でも、上限は超えない', () => {
    renderInput(HUMIDITY, '250');

    const slider = screen.getByRole<HTMLInputElement>('slider');
    expect([slider.min, slider.max, slider.value]).toEqual(['0', '100', '100']);
  });

  it('空欄・読めない文字は、スライダーを最小の位置にして、「未入力」と読み上げる。全角の数字は読む', () => {
    const { unmount } = render(
      <EntryValueInput control={CONTROL} item={HUMIDITY} text="" onChange={vi.fn()} />,
    );
    expect(screen.getByRole('slider').getAttribute('aria-valuetext')).toBe('未入力');
    unmount();

    render(<EntryValueInput control={CONTROL} item={HUMIDITY} text="６０" onChange={vi.fn()} />);
    expect(screen.getByRole('slider').getAttribute('aria-valuetext')).toBe('60%');
  });

  describe('ステッパー（欄の右端の内側の上下の矢印と、上下キー）', () => {
    it('範囲の目安のない項目（刻みがない）は、ステッパーのボタンを出さない', () => {
      renderInput(PLAIN_ITEM, '5');

      expect(screen.queryByRole('button')).toBeNull();
      expect(document.querySelector('.number-stepper-buttons')).toBeNull();
    });

    it('数値の欄と矢印のボタンを、1 つの枠（.number-stepper）に入れる。矢印は、欄の右端に縦に 2 つ（上が増やす、下が減らす）で、Tab の順に入れない', () => {
      renderInput(HUMIDITY, '60');

      const stepper = document.querySelector('.number-stepper');
      expect(stepper?.firstElementChild).toBe(screen.getByRole('textbox'));
      expect(stepper?.lastElementChild?.className).toBe('number-stepper-buttons');
      const buttons = screen.getAllByRole('button');
      expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
        '湿度を刻みずつ増やす',
        '湿度を刻みずつ減らす',
      ]);
      expect(buttons.map((button) => button.textContent)).toEqual(['▲', '▼']);
      for (const button of buttons) {
        expect(button.getAttribute('tabindex')).toBe('-1');
        expect(button.closest('.number-stepper-buttons')).not.toBeNull();
        expect(button.className).toBe('number-stepper-button');
      }
    });

    it('スタイル: 枠は 1 つ（数値の欄は枠なし）。矢印は縦に並び、欄の高さは、ほかの入力欄と同じ 40px。矢印の押せる大きさは幅 28px・高さ 20px（狭い幅は幅 40px）。判断基準の編集は、条件名を 1 行目に全幅で置き、閾値を次の行に 4 列で並べる。狭い幅では、スライダーを全幅の 1 行目に置く', () => {
      const css = readFileSync('src/frontend/styles/management.css', 'utf8');
      const rule = (selector: string): string => {
        const start = css.indexOf(`${selector} {`);
        return start < 0 ? '' : css.slice(start, css.indexOf('}', start));
      };
      const narrow = css.slice(
        css.indexOf('@media (width <= 480px) {', css.indexOf('.number-stepper-button')),
      );
      const narrowGrid = css.slice(
        css.indexOf('@media (width <= 480px) {', css.indexOf('.threshold-controls {')),
      );

      expect(rule('.number-stepper')).toContain('border: 1px solid var(--color-border-control)');
      expect(rule('.number-stepper > input')).toContain('border: 0');
      expect(rule('.number-stepper-buttons')).toContain('flex-direction: column');
      expect(rule('.number-stepper-button')).toContain('min-width: 28px');
      expect(rule('.number-stepper')).toContain('min-height: 40px');
      expect(rule('.number-stepper-button')).toContain('min-height: 0');
      // 判断基準の編集: 条件名は 1 行目に全幅、閾値は次の行に 4 列で並べる
      expect(rule('.criterion-card .form-grid')).toContain('repeat(4, minmax(0, 1fr))');
      expect(rule('.criterion-card .form-grid > .field:first-child')).toContain(
        'grid-column: 1 / -1',
      );
      expect(narrowGrid).toContain('grid-template-columns: minmax(0, 1fr)');
      expect(narrow).toContain('min-width: 40px');
    });

    it('矢印のボタンで、項目の刻み（湿度は 0.1）ずつ増減する', () => {
      const onChange = renderInput(HUMIDITY, '60');

      fireEvent.click(screen.getByRole('button', { name: '湿度を刻みずつ増やす' }));
      expect(onChange).toHaveBeenLastCalledWith('60.1');
      fireEvent.click(screen.getByRole('button', { name: '湿度を刻みずつ減らす' }));
      expect(onChange).toHaveBeenLastCalledWith('59.9');
    });

    it('数値の欄の上下キーで、刻みずつ増減する（ページのスクロールは止める）', () => {
      const onChange = renderInput(HUMIDITY, '60');
      const input = screen.getByRole('textbox');

      expect(fireEvent.keyDown(input, { key: 'ArrowUp' })).toBe(false);
      expect(onChange).toHaveBeenLastCalledWith('60.1');
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      expect(onChange).toHaveBeenLastCalledWith('59.9');
      onChange.mockClear();
      expect(fireEvent.keyDown(input, { key: 'ArrowLeft' })).toBe(true);
      expect(onChange).not.toHaveBeenCalled();
    });

    it('刻みの倍数でない値からも、刻みずつ増減する。小数の刻み（温度 0.5）の誤差は出さない', () => {
      expect(stepEntryValue('60.3', 1, 0.5, HUMIDITY)).toBe('60.8');
      expect(stepEntryValue('0.1', 1, 0.2, HUMIDITY)).toBe('0.3');
      expect(stepEntryValue('13', 1, 10, OPEN_RANGE)).toBe('23');
    });

    it('空欄・読めない文字は、0 から増減する。全角の数字は読む', () => {
      expect(stepEntryValue('', 1, 1, HUMIDITY)).toBe('1');
      expect(stepEntryValue('abc', 1, 10, HUMIDITY)).toBe('10');
      expect(stepEntryValue('６０', 1, 1, HUMIDITY)).toBe('61');
    });

    it('保存できる範囲（最小・上限）の外へは、増減しない。上限のない項目は、上限なしで増やせる', () => {
      expect(stepEntryValue('0', -1, 1, HUMIDITY)).toBe('0');
      expect(stepEntryValue('100', 1, 1, HUMIDITY)).toBe('100');
      expect(stepEntryValue('99.5', 1, 1, HUMIDITY)).toBe('100');
      expect(stepEntryValue('1000', 1, 10, OPEN_RANGE)).toBe('1010');
    });
  });
});
