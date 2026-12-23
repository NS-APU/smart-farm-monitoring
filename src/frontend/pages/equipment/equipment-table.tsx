import type { ReactNode } from 'react';
import type { Equipment } from '@smart-farm/shared/schemas/equipment';
import { MESSAGES } from '../../i18n/messages.ts';

const TEXT = MESSAGES.equipment;

export interface EquipmentTableProps {
  readonly items: readonly Equipment[];
  readonly canManage: boolean;
  readonly canAssign: boolean;
  readonly canReadIngestion: boolean;
  readonly onEdit: (equipment: Equipment) => void;
  readonly onConnect: (equipment: Equipment) => void;
  readonly onAssign: (equipment: Equipment) => void;
  readonly onDelete: (equipment: Equipment) => void;
}

/** 設備の一覧表（ハウス → 配下の設備）。操作は、権限に応じて出す。 */
export function EquipmentTable(props: EquipmentTableProps): ReactNode {
  const { canManage, canAssign, canReadIngestion } = props;
  const showActions = canManage || canAssign || canReadIngestion;

  function row(equipment: Equipment): ReactNode {
    const isChild = equipment.equipmentType !== 'FACILITY';
    return (
      <tr
        key={equipment.equipmentId}
        data-testid="equipment-row"
        data-equipment-id={equipment.equipmentId}
      >
        <td className={isChild ? 'tree-child' : 'tree-parent'} data-label={TEXT.type}>
          {TEXT.typeLabels[equipment.equipmentType]}
        </td>
        <td data-label={TEXT.id}>{equipment.equipmentId}</td>
        <td data-label={TEXT.name}>{equipment.name}</td>
        <td data-label={TEXT.externalId}>{equipment.externalId ?? MESSAGES.common.missingValue}</td>
        {showActions ? (
          <td data-label={TEXT.actions}>
            <div className="row-actions">
              {canManage ? (
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => {
                    props.onEdit(equipment);
                  }}
                >
                  {TEXT.edit}
                </button>
              ) : null}
              {canReadIngestion && isChild ? (
                <button
                  type="button"
                  className="button-secondary"
                  aria-label={TEXT.connectionDialog.openLabel(equipment.name)}
                  data-testid={`equipment-connect-${equipment.equipmentId}`}
                  onClick={() => {
                    props.onConnect(equipment);
                  }}
                >
                  {TEXT.connectionDialog.open}
                </button>
              ) : null}
              {canAssign && !isChild ? (
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => {
                    props.onAssign(equipment);
                  }}
                >
                  {TEXT.facilityAccess.assign}
                </button>
              ) : null}
              {canManage ? (
                <button
                  type="button"
                  className="button-danger-outline"
                  onClick={() => {
                    props.onDelete(equipment);
                  }}
                >
                  {MESSAGES.form.delete}
                </button>
              ) : null}
            </div>
          </td>
        ) : null}
      </tr>
    );
  }

  return (
    <div className="table-scroll">
      <table className="data-table card-table equipment-table">
        <thead>
          <tr>
            <th scope="col">{TEXT.type}</th>
            <th scope="col">{TEXT.id}</th>
            <th scope="col">{TEXT.name}</th>
            <th scope="col">{TEXT.externalId}</th>
            {showActions ? <th scope="col">{TEXT.actions}</th> : null}
          </tr>
        </thead>
        <tbody>{props.items.map(row)}</tbody>
      </table>
    </div>
  );
}
