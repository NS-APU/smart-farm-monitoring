import { useState, type ReactNode, type SyntheticEvent } from 'react';
import {
  EquipmentUpdateRequestSchema,
  type Equipment,
  type EquipmentUpdateRequest,
} from '@smart-farm/shared/schemas/equipment';
import { updateEquipment } from '../../api/management-endpoints.ts';
import { useAuth } from '../../auth/auth-context.tsx';
import { useAppState } from '../../components/app-state.tsx';
import { ConfirmDialog, Field, FormError } from '../../components/form-controls.tsx';
import { fieldErrorsOfZod } from '../../components/zod-errors.ts';
import { useFormErrors } from '../../hooks/use-form-errors.ts';
import { useSubmit } from '../../hooks/use-submit.ts';
import { MESSAGES } from '../../i18n/messages.ts';
import { withEvaluationNote } from '../../lib/evaluation-note.ts';
import { EquipmentNameField, ExternalIdField } from './equipment-fields.tsx';
import type { FormProps } from './types.ts';

const TEXT = MESSAGES.equipment;

/** 親のハウスの付け替えの確認を待っている保存（確定したら、この内容で保存する）。 */
interface PendingSave {
  readonly data: EquipmentUpdateRequest;
}

/**
 * 設備の修正（名称・データ上の識別子・親のハウス）。設備IDと種別は変更できない。ファイルパス・取得間隔・接続は、「接続設定」で変更する
 * （この修正では、いまの値のまま送る）。
 * 親のハウスを変えるときは、保存の前に、影響を示す確認を挟む（SC-10-7）。キャンセルは、保存せず、修正に戻る。
 */
export function EditForm(
  props: FormProps & { readonly equipment: Equipment; readonly onCancel: () => void },
): ReactNode {
  const { equipment } = props;
  const { api } = useAuth();
  const { reloadEquipment } = useAppState();
  const submit = useSubmit();
  const [name, setName] = useState(equipment.name);
  const [facilityId, setFacilityId] = useState(equipment.facilityId ?? '');
  const [externalId, setExternalId] = useState(equipment.externalId ?? '');
  const { errors, setClientErrors } = useFormErrors(submit);
  const [pendingParentChange, setPendingParentChange] = useState<PendingSave | undefined>(
    undefined,
  );
  const isFacility = equipment.equipmentType === 'FACILITY';

  async function handleSubmit(event: SyntheticEvent): Promise<void> {
    event.preventDefault();
    const parsed = EquipmentUpdateRequestSchema.safeParse({
      name,
      ...(isFacility || facilityId === '' ? {} : { facilityId }),
      ...(externalId.trim() === '' ? {} : { externalId }),
      // ファイルパス・取得間隔は、「接続設定」で変更する（この修正では、いまの値を、そのまま送る）
      ...(equipment.sourceFilePath === undefined
        ? {}
        : { sourceFilePath: equipment.sourceFilePath }),
      ...(equipment.intervalMinutes === undefined
        ? {}
        : { intervalMinutes: equipment.intervalMinutes }),
    });
    if (!parsed.success) {
      setClientErrors(fieldErrorsOfZod(parsed.error));
      return;
    }
    setClientErrors({});
    const input = { data: parsed.data };
    // 親のハウスを変えるときは、保存の前に、影響を示して確認する（親を変えない修正は、確認しない）
    if (!isFacility && facilityId !== '' && facilityId !== (equipment.facilityId ?? '')) {
      setPendingParentChange(input);
      return;
    }
    await save(input);
  }

  async function save(input: PendingSave): Promise<void> {
    const result = await submit.run(() => updateEquipment(api, equipment.equipmentId, input.data));
    if (!result.ok) {
      return;
    }
    reloadEquipment();
    props.onDone(withEvaluationNote(TEXT.updated, result.value.evaluation));
  }

  /** ハウスの名称（確認で、ID でなく名称を示す。分からなければ ID）。 */
  function facilityNameOf(id: string): string {
    return props.facilities.find((facility) => facility.equipmentId === id)?.name ?? id;
  }

  const busy = submit.busy;
  return (
    <form
      className="inline-form"
      noValidate
      aria-label={TEXT.editFormLabel(equipment.name)}
      data-testid="equipment-edit"
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      <div className="form-stack">
        {isFacility ? null : (
          <Field label={TEXT.facility} name="facilityId" error={errors.facilityId}>
            {(control) => (
              <select
                {...control}
                value={facilityId}
                onChange={(event) => {
                  setFacilityId(event.target.value);
                }}
              >
                {props.facilities.map((facility) => (
                  <option key={facility.equipmentId} value={facility.equipmentId}>
                    {facility.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <Field label={TEXT.id} name="equipmentId">
          {(control) => <input {...control} value={equipment.equipmentId} readOnly />}
        </Field>
        <EquipmentNameField value={name} onChange={setName} error={errors.name} />
        {isFacility ? null : (
          <ExternalIdField value={externalId} onChange={setExternalId} error={errors.externalId} />
        )}
      </div>
      <FormError message={submit.formMessage} />
      <div className="form-actions">
        <button type="submit" disabled={busy}>
          {busy ? MESSAGES.form.saving : MESSAGES.form.save}
        </button>
        <button type="button" className="button-secondary" onClick={props.onCancel}>
          {MESSAGES.form.cancel}
        </button>
      </div>
      {pendingParentChange === undefined ? null : (
        <ConfirmDialog
          title={TEXT.parentChange.title}
          message={TEXT.parentChange.message(
            facilityNameOf(equipment.facilityId ?? ''),
            facilityNameOf(facilityId),
          )}
          details={[
            { label: TEXT.parentChange.targetLabel, value: equipment.name },
            {
              label: TEXT.parentChange.fromLabel,
              value: facilityNameOf(equipment.facilityId ?? ''),
            },
            { label: TEXT.parentChange.toLabel, value: facilityNameOf(facilityId) },
          ]}
          notes={TEXT.parentChange.notes}
          confirmLabel={TEXT.parentChange.confirm}
          busy={busy}
          onConfirm={() => {
            setPendingParentChange(undefined);
            void save(pendingParentChange);
          }}
          onCancel={() => {
            setPendingParentChange(undefined);
          }}
        />
      )}
    </form>
  );
}
