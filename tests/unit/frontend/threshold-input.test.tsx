import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ThresholdInput } from '../../../src/frontend/components/threshold-input.tsx';
import type { ThresholdSliderRange } from '../../../src/shared/constants/criteria-ranges.ts';

const CONTROL = { id: 'field-1', 'aria-invalid': false, 'aria-describedby': undefined } as const;
const RATE_RANGE: ThresholdSliderRange = { min: 0, max: 100, step: 1 };
const TEMPERATURE_RANGE: ThresholdSliderRange = { min: -10, max: 50, step: 0.5 };

function renderInput(
  props: {
    readonly text: string;
    readonly range?: ThresholdSliderRange;
    readonly limits?: { readonly min?: number; readonly max?: number } | undefined;
    readonly editable?: boolean;
  },
  onChange = vi.fn(),
) {
  render(
    <ThresholdInput
      control={CONTROL}
      shortLabel="注意下限"
      unit="%"
      range={props.range ?? RATE_RANGE}
      text={props.text}
      value={Number(props.text)}
      savedValue={90}
      defaultValue={90}
      limits={props.limits}
      editable={props.editable ?? true}
      onChange={onChange}
    />,
  );
  return onChange;
}

describe('判断基準の閾値の入力（ThresholdInput）のステッパー', () => {
  it('数値の欄の右端の内側に、データ入力と同じ共通の部品（.number-stepper）で、上下の矢印を出す。スライダーと連動する', () => {
    renderInput({ text: '90' });

    const stepper = document.querySelector('.number-stepper');
    expect(stepper?.firstElementChild).toBe(screen.getByRole('textbox'));
    expect(stepper?.lastElementChild?.className).toBe('number-stepper-buttons');
    expect(
      screen.getAllByRole('button').map((button) => button.getAttribute('aria-label')),
    ).toEqual(['注意下限を刻みずつ増やす', '注意下限を刻みずつ減らす']);
    for (const button of screen.getAllByRole('button')) {
      expect(button.getAttribute('tabindex')).toBe('-1');
      expect(button.className).toBe('number-stepper-button');
    }
    expect(screen.getByRole('slider', { name: '注意下限のスライダー' })).toBeTruthy();
  });

  it('矢印のボタンと上下キーで、指標の刻みずつ増減する（小数の刻みの誤差は出さない）', () => {
    const onChange = renderInput({ text: '0.3', range: { min: 0, max: 3, step: 0.1 } });

    fireEvent.click(screen.getByRole('button', { name: '注意下限を刻みずつ増やす' }));
    expect(onChange).toHaveBeenLastCalledWith('0.4');
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'ArrowDown' });
    expect(onChange).toHaveBeenLastCalledWith('0.2');
  });

  it('範囲（limits）の外へは出さない', () => {
    const onChange = renderInput({ text: '100', limits: { min: 0, max: 100 } });

    fireEvent.click(screen.getByRole('button', { name: '注意下限を刻みずつ増やす' }));
    expect(onChange).toHaveBeenLastCalledWith('100');
  });

  it('範囲を持たない指標（温度）は、0 を越えて、負の値へ増減できる', () => {
    const onChange = renderInput({ text: '0', range: TEMPERATURE_RANGE });

    fireEvent.click(screen.getByRole('button', { name: '注意下限を刻みずつ減らす' }));
    expect(onChange).toHaveBeenLastCalledWith('-0.5');
  });

  it('空欄・読めない文字は、0 から増減する', () => {
    const onChange = renderInput({ text: '' });

    fireEvent.click(screen.getByRole('button', { name: '注意下限を刻みずつ増やす' }));
    expect(onChange).toHaveBeenLastCalledWith('1');
  });

  it('編集できない（権限がない）ときは、矢印のボタン・上下キーで、値を変えない', () => {
    const onChange = renderInput({ text: '90', editable: false });

    for (const button of screen.getAllByRole<HTMLButtonElement>('button')) {
      expect(button.disabled).toBe(true);
    }
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'ArrowUp' });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole<HTMLInputElement>('textbox').readOnly).toBe(true);
  });
});
