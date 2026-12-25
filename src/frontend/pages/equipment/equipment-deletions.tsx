import type { ReactNode } from 'react';
import type { EquipmentDeletionListResponse } from '@smart-farm/shared/schemas/equipment';
import { MESSAGES } from '../../i18n/messages.ts';

const TEXT = MESSAGES.equipment;

/** 削除中の設備の一覧（削除は、ジョブが進める。D-28）。なければ何も出さない。 */
export function EquipmentDeletions(props: {
  readonly data: EquipmentDeletionListResponse | undefined;
}): ReactNode {
  const { data } = props;
  if (data === undefined || data.items.length === 0) {
    return null;
  }
  return (
    <section
      className="panel equipment-deletions"
      aria-label={TEXT.deleting.heading}
      data-testid="equipment-deletions"
    >
      <h2>{TEXT.deleting.heading}</h2>
      <p className="muted">{TEXT.deleting.lead}</p>
      <ul>
        {data.items.map((item) => (
          <li key={item.equipmentId} data-testid="equipment-deletion-row">
            <strong>{item.name}</strong>
            {item.childNames.length === 0 ? null : (
              <span> （{TEXT.deleting.children(item.childNames)}）</span>
            )}
            <span> — {TEXT.deleting.status[item.status]}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
