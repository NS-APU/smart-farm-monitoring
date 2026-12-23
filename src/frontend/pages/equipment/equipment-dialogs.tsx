import type { ReactNode } from 'react';
import type { Equipment } from '@smart-farm/shared/schemas/equipment';
import type { FacilityAccessResponse } from '@smart-farm/shared/schemas/facility-access';
import { ConnectionSettingsDialog } from '../../components/connection-settings-dialog.tsx';
import { ConfirmDialog } from '../../components/form-controls.tsx';
import { Modal } from '../../components/modal.tsx';
import { MESSAGES } from '../../i18n/messages.ts';
import { ChildForm } from './child-form.tsx';
import { EditForm } from './edit-form.tsx';
import { FacilityForm } from './facility-form.tsx';
import { FacilityAccessPanel } from '../facility-access-panel.tsx';
import type { FormProps } from './types.ts';

const TEXT = MESSAGES.equipment;

/** 登録のダイアログ（ハウス／ロボット・環境センサー）。 */
export function EquipmentAddDialog(
  props: FormProps & {
    readonly adding: 'facility' | 'child';
    readonly onClose: () => void;
  },
): ReactNode {
  const { adding } = props;
  return (
    <Modal
      title={adding === 'facility' ? TEXT.dialogTitles.addFacility : TEXT.dialogTitles.addChild}
      testId="equipment-add-dialog"
      onClose={props.onClose}
    >
      {adding === 'facility' ? (
        <FacilityForm onDone={props.onDone} onCancel={props.onClose} />
      ) : (
        <ChildForm facilities={props.facilities} onDone={props.onDone} onCancel={props.onClose} />
      )}
    </Modal>
  );
}

/** 削除の確認のダイアログ（名前を入力して確認する。ハウスは、配下の設備の名称も示す）。 */
export function EquipmentDeleteDialog(props: {
  readonly target: Equipment;
  /** ハウスの配下の設備の名称（ハウスの削除の確認で、影響の範囲を示す）。 */
  readonly childNames: readonly string[];
  readonly busy: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}): ReactNode {
  const { target } = props;
  return (
    <ConfirmDialog
      title={TEXT.dialogTitles.delete[target.equipmentType]}
      question={TEXT.deleteQuestion[target.equipmentType]}
      message={
        target.equipmentType === 'FACILITY' ? TEXT.deleteFacilityMessage : TEXT.deleteMessage
      }
      details={[{ label: TEXT.name, value: target.name }]}
      notes={
        target.equipmentType === 'FACILITY'
          ? [TEXT.deleteTargetsNote([...props.childNames]), ...TEXT.deleteNotes]
          : TEXT.deleteNotes
      }
      typedConfirmation={{
        label: TEXT.deleteTyped[target.equipmentType],
        expected: target.name,
      }}
      confirmLabel={MESSAGES.form.delete}
      busy={props.busy}
      onConfirm={props.onConfirm}
      onCancel={props.onCancel}
    />
  );
}

/** 修正のダイアログ。 */
export function EquipmentEditDialog(
  props: FormProps & { readonly equipment: Equipment; readonly onClose: () => void },
): ReactNode {
  const { equipment } = props;
  return (
    <Modal
      title={TEXT.dialogTitles.edit[equipment.equipmentType]}
      testId="equipment-edit-dialog"
      onClose={props.onClose}
    >
      <EditForm
        key={equipment.equipmentId}
        equipment={equipment}
        facilities={props.facilities}
        onDone={props.onDone}
        onCancel={props.onClose}
      />
    </Modal>
  );
}

/** 接続設定のダイアログ（ロボット・環境センサー）。 */
export function EquipmentConnectionDialog(props: {
  readonly equipment: Equipment;
  readonly onDone: FormProps['onDone'];
  readonly onClose: () => void;
}): ReactNode {
  return (
    <Modal
      title={TEXT.connectionDialog.title}
      testId="connection-settings-dialog"
      onClose={props.onClose}
    >
      <ConnectionSettingsDialog
        key={props.equipment.equipmentId}
        equipment={props.equipment}
        onDone={props.onDone}
        onCancel={props.onClose}
      />
    </Modal>
  );
}

/** 閲覧の割り当てのダイアログ（ハウスごと）。 */
export function EquipmentAccessDialog(props: {
  readonly facility: Equipment;
  readonly access: FacilityAccessResponse;
  readonly onSaved: (message: string) => void;
  readonly onClose: () => void;
}): ReactNode {
  const { facility, access } = props;
  return (
    <Modal
      title={TEXT.facilityAccess.panelTitle}
      size="wide"
      testId="facility-access-dialog"
      onClose={props.onClose}
    >
      <FacilityAccessPanel
        key={facility.equipmentId}
        facility={facility}
        entry={access.facilities.find((item) => item.facilityId === facility.equipmentId)}
        users={access.users}
        onSaved={props.onSaved}
        onCancel={props.onClose}
      />
    </Modal>
  );
}
