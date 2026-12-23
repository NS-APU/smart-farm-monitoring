/**
 * 取り込み元を実行する順序（最後に取り込みを始めた日時が古い順）。
 */

import type { Equipment } from '@smart-farm/shared/schemas/equipment';
import type { IngestionSource } from '@smart-farm/shared/schemas/ingestion';
import { isAutoIngestionTarget } from './auto-target.ts';

/**
 * 取り込み元を、最後に取り込みを始めた日時が古い順に並べる（取り込みの開始の記録〔設備ごとの最終の実行〕の最も古いもの。
 * 一度も取り込んでいない設備を持つ取り込み元が、最優先。同じなら、元の順）。自動取り込みの対象の設備を持たない取り込み元は、最後にする。
 * 読み出しに失敗したときは、並べ替えず、元の順を返す（失敗は、取り込み元ごとの処理で、これまでどおり伝わる）。
 */
export async function orderByOldestStart(
  sources: readonly IngestionSource[],
  read: () => Promise<{
    readonly equipment: readonly Equipment[];
    readonly states: ReadonlyMap<string, Date>;
  }>,
): Promise<readonly IngestionSource[]> {
  let loaded;
  try {
    loaded = await read();
  } catch {
    return sources;
  }
  const lastStartOf = (source: IngestionSource): number => {
    const targets = loaded.equipment.filter(
      (item) => item.equipmentType === source.kind && isAutoIngestionTarget(item),
    );
    if (targets.length === 0) {
      return Number.POSITIVE_INFINITY;
    }
    return Math.min(
      ...targets.map(
        (item) => loaded.states.get(item.equipmentId)?.getTime() ?? Number.NEGATIVE_INFINITY,
      ),
    );
  };
  const keyed = sources.map((source) => ({ source, key: lastStartOf(source) }));
  // Array.prototype.sort は安定。-Infinity 同士・Infinity 同士の差は NaN になるため、比較で並べる
  return keyed
    .sort((left, right) => (left.key < right.key ? -1 : left.key > right.key ? 1 : 0))
    .map((item) => item.source);
}
