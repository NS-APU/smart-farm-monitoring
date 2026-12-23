import { useState, type ReactNode, type SyntheticEvent } from 'react';
import { EQUIPMENT_TYPES } from '@smart-farm/shared/constants/status';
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
import { EquipmentIdRuleNote, EquipmentNameField, ExternalIdField } from './equipment-fields.tsx';
import type { FormProps } from './types.ts';

const TEXT = MESSAGES.equipment;
const CHILD_TYPES = EQUIPMENT_TYPES.filter((type) => type !== 'FACILITY');

/** ロボット・環境センサーの登録（ハウスに紐づける。ダイアログの中に置く）。ファイルパス・取得間隔・接続は、登録のあと、「接続設定」で設定する。 */
export function ChildForm(props: FormProps & { readonly onCancel: () => void }): ReactNode {
  const { api } = useAuth();
  const { reloadEquipment } = useAppState();
  const submit = useSubmit();
  const [equipmentType, setEquipmentType] = useState<string>('ROBOT');
  const [facilityId, setFacilityId] = useState('');
  const [equipmentId, setEquipmentId] = useState('');
  const [name, setName] = useState('');
  const [externalId, setExternalId] = useState('');
  const { errors, setClientErrors } = useFormErrors(submit);

  async function handleSubmit(event: SyntheticEvent): Promise<void> {
    event.preventDefault();
    const parsed = EquipmentCreateRequestSchema.safeParse({
      equipmentId,
      equipmentType,
      name,
      ...(facilityId === '' ? {} : { facilityId }),
      ...(externalId.trim() === '' ? {} : { externalId }),
    });
    if (!parsed.success) {
      setClientErrors(fieldErrorsOfZod(parsed.error));
      return;
    }
    setClientErrors({});
    const result = await submit.run(() => createEquipment(api, parsed.data));
    if (!result.ok) {
      return;
    }
    reloadEquipment();
    setEquipmentId('');
    setName('');
    setExternalId('');
    props.onDone(withEvaluationNote(TEXT.created, result.value.evaluation), 'dataEntry');
  }

  const busy = submit.busy;
  return (
    <form
      className="inline-form"
      noValidate
      aria-label={TEXT.addChild}
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      <EquipmentIdRuleNote />
      <div className="form-stack">
        <Field label={TEXT.type} name="equipmentType" error={errors.equipmentType} required>
          {(control) => (
            <select
              {...control}
              value={equipmentType}
              onChange={(event) => {
                setEquipmentType(event.target.value);
              }}
            >
              {CHILD_TYPES.map((type) => (
                <option key={type} value={type}>
                  {TEXT.typeLabels[type]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={TEXT.facility} name="facilityId" error={errors.facilityId} required>
          {(control) => (
            <select
              {...control}
              value={facilityId}
              onChange={(event) => {
                setFacilityId(event.target.value);
              }}
            >
              <option value="">{MESSAGES.entry.selectPlaceholder}</option>
              {props.facilities.map((facility) => (
                <option key={facility.equipmentId} value={facility.equipmentId}>
                  {facility.name}
                </option>
              ))}
            </select>
          )}
        </Field>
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
        <ExternalIdField value={externalId} onChange={setExternalId} error={errors.externalId} />
      </div>
      <p className="field-note muted" data-testid="equipment-connection-after-register">
        {TEXT.connectionDialog.afterRegister}
      </p>
      <FormError message={submit.formMessage} />
      <div className="form-actions">
        <button type="submit" disabled={busy}>
          {TEXT.addSubmit}
        </button>
        <button type="button" className="button-secondary" onClick={props.onCancel}>
          {MESSAGES.form.cancel}
        </button>
      </div>
    </form>
  );
}
