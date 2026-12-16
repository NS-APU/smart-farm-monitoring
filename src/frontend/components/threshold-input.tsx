/**
 * 判断基準の閾値の入力（SC-13）。スライダーと数値の欄が連動し、範囲の目安・単位・既定値・現在値と変更後の値を示す。
 * 数値の欄が入力の本体（ラベル・エラー・検証は、これまでどおり）で、スライダーは、目安の範囲での調整の補助。
 * 数値の欄には、データ入力と同じステッパー（共通の部品 number-stepper.tsx。欄の右端の内側に、上下の矢印のボタン。上下キーでも）を設け、指標ごとの刻み（共有の定義 input-steps.ts。スライダーの目盛りと同じ）ずつ増減する。
 * 保存できる値の範囲は、スライダーの範囲ではない（範囲外の値は、数値の欄に入力でき、スライダーの範囲が広がる）。
 */

import type { ReactNode } from 'react';
import type { ThresholdSliderRange } from '@smart-farm/shared/constants/criteria-ranges';
import { MESSAGES } from '../i18n/messages.ts';
import type { FieldControlProps } from './form-controls.tsx';
import { NumberStepper, type StepLimits } from './number-stepper.tsx';
import { Icon } from './icon.tsx';
import { sliderValueText } from './threshold-slider.ts';

const TEXT = MESSAGES.criteria;

export interface ThresholdInputProps {
  readonly control: FieldControlProps;
  /** スライダーの名前に使う、閾値の短い名前（例: 注意下限）。数値の欄のラベルを含めない（同じラベルが 2 つにならないように）。 */
  readonly shortLabel: string;
  readonly unit: string;
  readonly range: ThresholdSliderRange;
  /** 入力欄の文字。 */
  readonly text: string;
  /** 入力欄の文字を数値として読んだ値（読めなければ NaN）。 */
  readonly value: number;
  /** 保存されている値（現在値）。 */
  readonly savedValue: number;
  /** 既定値（SC-13-3）。比べる既定値がなければ undefined（示さない）。 */
  readonly defaultValue: number | undefined;
  /** ステッパーで増減できる値の範囲（保存の検証の範囲。率〔%〕は 0〜100）。範囲がなければ省略する。 */
  readonly limits?: StepLimits | undefined;
  readonly editable: boolean;
  readonly onChange: (text: string) => void;
}

function withUnit(value: number, unit: string): string {
  return `${String(value)}${unit}`;
}

export function ThresholdInput(props: ThresholdInputProps): ReactNode {
  const { range, value, savedValue, defaultValue, unit } = props;
  const valid = Number.isFinite(value);
  const sliderValue = valid ? Math.min(Math.max(value, range.min), range.max) : range.min;
  const changed = valid && value !== savedValue;
  // 既定値と違う（変更済み）かは、保存されている値で決める（入力の途中の値ではない）
  const differsFromDefault = defaultValue !== undefined && savedValue !== defaultValue;
  return (
    <div className="threshold-input">
      <div className="threshold-controls">
        <input
          type="range"
          className="threshold-slider"
          aria-label={`${props.shortLabel}${TEXT.sliderSuffix}`}
          aria-valuetext={valid ? withUnit(value, unit) : TEXT.notANumber}
          min={range.min}
          max={range.max}
          step={range.step}
          value={sliderValue}
          disabled={!props.editable}
          onChange={(event) => {
            props.onChange(sliderValueText(Number(event.target.value), range.step));
          }}
        />
        <NumberStepper
          control={props.control}
          label={props.shortLabel}
          text={props.text}
          step={range.step}
          limits={props.limits}
          readOnly={!props.editable}
          onChange={props.onChange}
        />
      </div>
      <p className="threshold-meta muted" data-testid="threshold-meta">
        <span>
          {TEXT.rangeHint}: {withUnit(range.min, unit)}〜{withUnit(range.max, unit)}
        </span>
        {defaultValue === undefined ? null : (
          <span
            className={
              differsFromDefault
                ? 'threshold-default threshold-default-changed'
                : 'threshold-default'
            }
            data-testid="threshold-default"
          >
            {differsFromDefault ? <Icon name="info" size={14} /> : null}
            {TEXT.defaultValue}: {withUnit(defaultValue, unit)}
            {differsFromDefault ? `（${TEXT.defaultChanged}）` : ''}
          </span>
        )}
        <span>
          {TEXT.currentValue}: {withUnit(savedValue, unit)}
        </span>
        <span className={changed ? 'threshold-changed' : undefined}>
          {TEXT.afterValue}: {valid ? withUnit(value, unit) : '—'}
          {valid && !changed ? `（${TEXT.unchanged}）` : ''}
        </span>
      </p>
    </div>
  );
}
