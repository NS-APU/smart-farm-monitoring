import type { ReactNode } from 'react';
import { Field } from '../../components/form-controls.tsx';
import { MESSAGES } from '../../i18n/messages.ts';

const TEXT = MESSAGES.equipment;

/** 設備 ID の付け方の説明（登録のフォームの先頭）。 */
export function EquipmentIdRuleNote(): ReactNode {
  return (
    <p className="field-note muted" data-testid="equipment-id-rule">
      {TEXT.idRule}
    </p>
  );
}

interface TextFieldProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly error: string | undefined;
}

/** 設備の名称（必須）。 */
export function EquipmentNameField(props: TextFieldProps): ReactNode {
  return (
    <Field label={TEXT.name} name="name" error={props.error} required>
      {(control) => (
        <input
          {...control}
          value={props.value}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

/** データ上の識別子（任意）。 */
export function ExternalIdField(props: TextFieldProps): ReactNode {
  return (
    <Field label={TEXT.externalId} name="externalId" error={props.error} hint={TEXT.externalIdHint}>
      {(control) => (
        <input
          {...control}
          value={props.value}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        />
      )}
    </Field>
  );
}
