import { describe, expect, it } from 'vitest';
import { stepNumberText, textToNumber } from '../../../src/frontend/components/number-stepper.tsx';

describe('数値の欄のステッパー（共通の部品）の増減', () => {
  it('刻みずつ増減し、小数の誤差を出さない', () => {
    expect(stepNumberText('0.1', 1, 0.1)).toBe('0.2');
    expect(stepNumberText('0.3', 1, 0.1)).toBe('0.4');
    expect(stepNumberText('0.005', 1, 0.001)).toBe('0.006');
    expect(stepNumberText('10', -1, 0.5)).toBe('9.5');
  });

  it('刻みの倍数でない値からも、刻みずつ増減する', () => {
    expect(stepNumberText('12', 1, 10)).toBe('22');
  });

  it('空欄・読めない文字は 0 から増減する。全角の数字は読む', () => {
    expect(stepNumberText('', 1, 5)).toBe('5');
    expect(stepNumberText('abc', -1, 5)).toBe('-5');
    expect(stepNumberText('３０', 1, 5)).toBe('35');
    expect(textToNumber('')).toBeNaN();
    expect(textToNumber('１．５')).toBe(1.5);
  });

  it('範囲（最小・最大）の外へは出さない。範囲がなければ、制限しない', () => {
    expect(stepNumberText('100', 1, 1, { min: 0, max: 100 })).toBe('100');
    expect(stepNumberText('0', -1, 1, { min: 0, max: 100 })).toBe('0');
    expect(stepNumberText('0', -1, 1)).toBe('-1');
  });
});
