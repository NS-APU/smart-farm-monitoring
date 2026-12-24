/** Field の必須の印（見た目の * と、支援技術向けの aria-required）の単体テスト。 */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Field } from '../../../src/frontend/components/form-controls.tsx';

describe('Field の必須の指定', () => {
  it('required のとき、入力に aria-required="true" を付け、ラベルの * は支援技術に読ませない', () => {
    const { container } = render(
      <Field label="名前" name="name" required>
        {(control) => <input {...control} />}
      </Field>,
    );

    expect(screen.getByRole('textbox').getAttribute('aria-required')).toBe('true');
    expect(container.querySelector('.required-mark')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('required の指定がなければ、aria-required を付けない', () => {
    const { container } = render(
      <Field label="名前" name="name">
        {(control) => <input {...control} />}
      </Field>,
    );

    expect(screen.getByRole('textbox').hasAttribute('aria-required')).toBe(false);
    expect(container.querySelector('.required-mark')).toBeNull();
  });
});
