import type { Equipment } from '@smart-farm/shared/schemas/equipment';

/** 登録・修正の後に、次にすることの案内（SC-10-9）。 */
export type NextStep = 'registerChild' | 'dataEntry';

export interface FormProps {
  readonly facilities: readonly Equipment[];
  readonly onDone: (message: string, next?: NextStep) => void;
}
