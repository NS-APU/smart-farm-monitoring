/** 取り込み元（sourceId）の表示名。知らない取り込み元は、識別子のまま。 */

import { MESSAGES } from '../i18n/messages.ts';

export function sourceName(sourceId: string): string {
  const names: Readonly<Record<string, string>> = MESSAGES.ingestion.sourceNames;
  return names[sourceId] ?? sourceId;
}
