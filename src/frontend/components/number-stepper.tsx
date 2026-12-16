/**
 * 数値の欄のステッパー（データ入力 SC-06・判断基準の編集 SC-13 で共通）。
 * 数値の欄の右端の内側に、上下の矢印のボタン（上が増やす、下が減らす）を縦に並べ、枠を 1 つにして、1 つの入力欄に見せる。
 * 矢印のボタンは Tab の順に入れず（キーボードは、数値の欄の上下キーで増減する）、刻みずつ増減する。
 * 刻みは入力の補助で、刻みの倍数でない値も入力できる（保存の検証は、これまでどおり）。
 * 見た目（枠・押せる大きさ・ライト／ダーク）は、`.number-stepper*`（management.css）で、1 か所に持つ。
 */

import type { KeyboardEvent, ReactNode } from 'react';
import { MESSAGES } from '../i18n/messages.ts';
import type { FieldControlProps } from './form-controls.tsx';
import { normalizeNumberText } from './number-text.ts';
import { roundToStep } from './threshold-slider.ts';

const TEXT = MESSAGES.common;

export interface StepLimits {
  readonly min?: number | undefined;
  readonly max?: number | undefined;
}

/** 入力欄の文字を、数値として読む。空欄・読めない文字は NaN。 */
export function textToNumber(text: string): number {
  const normalized = normalizeNumberText(text);
  return normalized === '' ? Number.NaN : Number(normalized);
}

/**
 * ステッパーで増減した値の文字。入力欄が空・読めないときは、0 から増減する。
 * 範囲（最小・最大）の外へは出さない。浮動小数点の誤差は、刻みの桁数に丸めて除く。
 */
export function stepNumberText(
  text: string,
  direction: 1 | -1,
  step: number,
  limits: StepLimits = {},
): string {
  const current = textToNumber(text);
  const base = Number.isFinite(current) ? current : 0;
  let next = roundToStep(base + direction * step, step);
  if (limits.min !== undefined) {
    next = Math.max(next, limits.min);
  }
  if (limits.max !== undefined) {
    next = Math.min(next, limits.max);
  }
  return String(next);
}

export interface NumberStepperProps {
  readonly control: FieldControlProps;
  /** ボタンの名前に使う、項目の名前（例: 温度。「温度を刻みずつ増やす」）。数値の欄のラベルを含めない。 */
  readonly label: string;
  readonly text: string;
  /** 刻み。未定義なら、ステッパー（矢印のボタン・上下キー）を出さず、数値の欄だけにする。 */
  readonly step: number | undefined;
  readonly limits?: StepLimits | undefined;
  /** 編集できない（権限がない）。数値の欄は読み取り専用、矢印のボタンは操作できない。 */
  readonly readOnly?: boolean;
  readonly onChange: (text: string) => void;
}

export function NumberStepper(props: NumberStepperProps): ReactNode {
  const { step, text, limits, readOnly = false } = props;
  const stepBy = (direction: 1 | -1): void => {
    if (step !== undefined && !readOnly) {
      props.onChange(stepNumberText(text, direction, step, limits));
    }
  };
  return (
    <div className="number-stepper">
      <input
        {...props.control}
        inputMode="decimal"
        autoComplete="off"
        value={text}
        readOnly={readOnly}
        onChange={(event) => {
          props.onChange(event.target.value);
        }}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
          if (step === undefined || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) {
            return;
          }
          event.preventDefault();
          stepBy(event.key === 'ArrowUp' ? 1 : -1);
        }}
      />
      {step === undefined ? null : (
        <div className="number-stepper-buttons">
          <button
            type="button"
            tabIndex={-1}
            className="number-stepper-button"
            aria-label={`${props.label}${TEXT.stepUpSuffix}`}
            disabled={readOnly}
            onClick={() => {
              stepBy(1);
            }}
          >
            <span aria-hidden="true">▲</span>
          </button>
          <button
            type="button"
            tabIndex={-1}
            className="number-stepper-button"
            aria-label={`${props.label}${TEXT.stepDownSuffix}`}
            disabled={readOnly}
            onClick={() => {
              stepBy(-1);
            }}
          >
            <span aria-hidden="true">▼</span>
          </button>
        </div>
      )}
    </div>
  );
}
