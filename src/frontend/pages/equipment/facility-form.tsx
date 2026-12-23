import { useState, type ReactNode, type SyntheticEvent } from 'react';
import { EquipmentCreateRequestSchema } from '@smart-farm/shared/schemas/equipment';
import { createEquipment } from '../../api/management-endpoints.ts';
import { useAuth } from '../../auth/auth-context.tsx';
import { useAppState } from '../../components/app-state.tsx';
import { Field, FormError } from '../../components/form-controls.tsx';
import { fieldErrorsOfZod } from '../../components/zod-errors.ts';
import { useFormErrors } from '../../hooks/use-form-errors.ts';
import { useSubmit } from '../../hooks/use-submit.ts';
import { MESSAGES } from '../../i18n/messages.ts';
import { withEvaluationNote } from '../../lib/evaluation-note.ts';
import { EquipmentIdRuleNote, EquipmentNameField } from './equipment-fields.tsx';
import type { FormProps } from './types.ts';

const TEXT = MESSAGES.equipment;

/** ハウスの登録（ダイアログの中に置く）。 */
export function FacilityForm(
  props: Pick<FormProps, 'onDone'> & { readonly onCancel: () => void },
): ReactNode {
  const { api } = useAuth();
  const { reloadEquipment } = useAppState();
  const submit = useSubmit();
  const [equipmentId, setEquipmentId] = useState('');
  const [name, setName] = useState('');
  const { errors, setClientErrors } = useFormErrors(submit);

  async function handleSubmit(event: SyntheticEvent): Promise<void> {
    event.preventDefault();
    const parsed = EquipmentCreateRequestSchema.safeParse({
      equipmentId,
      equipmentType: 'FACILITY',
      name,
    });
    if (!parsed.success) {
      setClientErrors(fieldErrorsOfZod(parsed.error));
      return;
    }
    setClientErrors({});
    const result = await submit.run(() => createEquipment(api, parsed.data));
    if (result.ok) {
      setEquipmentId('');
      setName('');
      reloadEquipment();
      props.onDone(withEvaluationNote(TEXT.created, result.value.evaluation), 'registerChild');
    }
  }

  return (
    <form
      className="inline-form"
      noValidate
      aria-label={TEXT.addFacility}
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      <EquipmentIdRuleNote />
      <div className="form-stack">
        <Field label={TEXT.id} name="equipmentId" error={errors.equipmentId} required>
          {(control) => (
            <input
              {...control}
              value={equipmentId}
              onChange={(event) => {
                setEquipmentId(event.target.value);
              }}
            />
          )}
        </Field>
        <EquipmentNameField value={name} onChange={setName} error={errors.name} />
      </div>
      <FormError message={submit.formMessage} />
      <div className="form-actions">
        <button type="submit" disabled={submit.busy}>
          {TEXT.addSubmit}
        </button>
        <button type="button" className="button-secondary" onClick={props.onCancel}>
          {MESSAGES.form.cancel}
        </button>
      </div>
    </form>
  );
}
