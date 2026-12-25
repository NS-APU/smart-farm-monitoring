/**
 * ステータスコードの名称の表（コード値 → 名称）。値の表示で、ステータスコードを名称にするために使う。
 * ステータスコードの管理（SC-12）での変更を、約1分で反映する。取得し直して内容が変わるまで、同じ参照を返す。
 */

import { useMemo } from 'react';
import { useStatusCodes } from './use-status-codes.ts';

export function useStatusNames(): ReadonlyMap<string, string> {
  const { data } = useStatusCodes();
  return useMemo(() => new Map(data?.items.map((item) => [item.code, item.name])), [data]);
}
