/**
 * 設備の並び（登録順）。作成日時の早い順で、同じなら設備の識別子の昇順。
 * 設備の一覧が返す順は、保存先によって違う（DynamoDB は識別子の昇順）ため、「登録順で先頭」を決める処理と、画面の一覧は、この順で並べる。
 */

import type { Equipment } from '@smart-farm/shared/schemas/equipment';

export function byCreation(left: Equipment, right: Equipment): number {
  return (
    left.createdAt.localeCompare(right.createdAt) ||
    left.equipmentId.localeCompare(right.equipmentId)
  );
}
