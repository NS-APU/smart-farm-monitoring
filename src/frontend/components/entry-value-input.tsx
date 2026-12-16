/**
 * データ入力（SC-06）の、数値の項目の入力。数値の欄と、スライダーが連動し、範囲の目安と単位を示す。
 * 数値の欄が入力の本体（ラベル・ヒント〔入力できる値の説明〕・エラー・検証は、これまでどおり）で、スライダーは、目安の範囲での調整の補助。
 * 目安を超える値は、数値の欄に入力でき（保存できる上限までは）、スライダーの範囲が、その値を含むように広がる。
 * 範囲の目安は、shared の entry-ranges.ts（仮の値）。保存できる範囲（最小・手動入力の上限）は、超えない。
 * 数値の欄には、ステッパー（共通の部品 number-stepper.tsx。欄の右端の内側に、上下の矢印のボタン。キーボードの上下キーでも）を設け、項目ごとの刻み（共有の定義 input-steps.ts。判断基準の編集と同じ）ずつ増減する。
 * 刻みは入力の補助で、刻みの倍数でない値も入力できる（保存の検証は、これまでどおり）。
 */

import type { ReactNode } from 'react';
import { manualMaxOf, type ItemDefinition } from '@smart-farm/shared/constants/items';
import { findEntrySliderRange } from '@smart-farm/shared/constants/entry-ranges';
import type { ThresholdSliderRange } from '@smart-farm/shared/constants/criteria-ranges';
import { MESSAGES } from '../i18n/messages.ts';
import type { FieldControlProps } from './form-controls.tsx';
import { NumberStepper, stepNumberText, textToNumber } from './number-stepper.tsx';
import { extendSliderRange, sliderValueText } from './threshold-slider.ts';

const TEXT = MESSAGES.entry;

export interface EntryValueInputProps {
  readonly control: FieldControlProps;
  readonly item: ItemDefinition;
  /** 入力欄の文字。 */
  readonly text: string;
  readonly onChange: (text: string) => void;
}

/** 保存できる範囲（最小・手動入力の上限）の中に、スライダーの範囲を収める。 */
function withinLimits(range: ThresholdSliderRange, item: ItemDefinition): ThresholdSliderRange {
  const limitMax = manualMaxOf(item);
  return {
    min: item.min === undefined ? range.min : Math.max(range.min, item.min),
    max: limitMax === undefined ? range.max : Math.min(range.max, limitMax),
    step: range.step,
  };
}

/**
 * ステッパーで増減した値の文字。入力欄が空・読めないときは、0 から増減する。
 * 保存できる範囲（最小・手動入力の上限）の外へは出さない。浮動小数点の誤差は、刻みの桁数に丸めて除く。
 */
export function stepEntryValue(
  text: string,
  direction: 1 | -1,
  step: number,
  item: ItemDefinition,
): string {
  return stepNumberText(text, direction, step, { min: item.min, max: manualMaxOf(item) });
}

export function EntryValueInput(props: EntryValueInputProps): ReactNode {
  const { item, text } = props;
  const base = findEntrySliderRange(item.itemKey);
  const value = textToNumber(text);
  const valid = Number.isFinite(value);
  const range =
    base === undefined ? undefined : withinLimits(extendSliderRange(base, [value]), item);
  return (
    <div className="threshold-input">
      <div className="threshold-controls">
        {range === undefined ? null : (
          <input
            type="range"
            className="threshold-slider"
            aria-label={`${item.label}${MESSAGES.criteria.sliderSuffix}`}
            aria-valuetext={valid ? `${String(value)}${item.unit}` : TEXT.sliderEmpty}
            min={range.min}
            max={range.max}
            step={range.step}
            value={valid ? Math.min(Math.max(value, range.min), range.max) : range.min}
            onChange={(event) => {
              props.onChange(sliderValueText(Number(event.target.value), range.step));
            }}
          />
        )}
        <NumberStepper
          control={props.control}
          label={item.label}
          text={text}
          step={range?.step}
          limits={{ min: item.min, max: manualMaxOf(item) }}
          onChange={props.onChange}
        />
      </div>
      {range === undefined ? null : (
        <p className="threshold-meta muted" data-testid="entry-slider-meta">
          <span>
            {TEXT.rangeHint}: {String(range.min)}〜{String(range.max)}
            {item.unit}
          </span>
        </p>
      )}
    </div>
  );
}
