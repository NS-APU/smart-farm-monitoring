/** ハンドラで共通に使う、リクエストの読み取りの補助（操作者・パスのパラメータ・対象の設備）。 */

import type { Context } from 'hono';
import { VIEWPOINT_IDS, type ViewpointId } from '@smart-farm/shared/constants/viewpoints';
import { AppError } from '@smart-farm/shared/errors';
import {
  NotificationIdSchema,
  type EquipmentId,
  type NotificationId,
  type UserId,
} from '@smart-farm/shared/schemas/common';
import {
  canViewEquipment,
  filterEquipmentTree,
  type EquipmentScope,
} from '../application/access/facility-scope.ts';
import { EQUIPMENT_NOT_FOUND_MESSAGE } from '../application/equipment/require-active-equipment.ts';
import type { ApiDeps, AppEnv } from './api-deps.ts';
import { clientAddressOf } from './client-address.ts';
import { parseInput } from './request-parsing.ts';

/**
 * ログインの試行回数の制限に使う、接続元のキー。
 * 接続元を取得できない環境では、ユーザー ID 単位で数える（1 人の失敗が、全員のログインを止めない）。
 */
export function clientKeyOf(
  c: Context<AppEnv>,
  deps: Pick<ApiDeps, 'trustedProxyHops' | 'clientIpHeader'>,
  fallbackUserId: string,
): string {
  return (
    clientAddressOf(c, deps.trustedProxyHops, deps.clientIpHeader) ??
    `user-without-address:${fallbackUserId}`
  );
}

/** パスの通知 ID。不正な値は VALIDATION_ERROR（400）。 */
export function notificationIdOf(c: Context<AppEnv>): NotificationId {
  return parseInput(NotificationIdSchema, c.req.param('notificationId'));
}

/** 操作者（ログイン中の利用者）。認証は、ルートの宣言（route-table.ts）に従って済んでいる。 */
export function actorOf(c: Context<AppEnv>): UserId {
  return c.get('user').userId;
}

/** パスのパラメータ。空・未指定は、リソースが見つからないものとして NOT_FOUND（メッセージは、対象に合わせて指定できる）。 */
export function pathParam(
  c: Context<AppEnv>,
  name: string,
  notFoundMessage = '指定されたリソースが見つかりません。',
): string {
  const value = c.req.param(name);
  if (value === undefined || value === '') {
    throw new AppError('NOT_FOUND', notFoundMessage);
  }
  return value;
}

/**
 * パスの観点 ID。未知の観点は NOT_FOUND（404。観点が見つかりません。）。
 * 観点 ID を受け取るハンドラで共通に使い、検証の挙動をそろえる。
 */
export function viewpointIdOf(c: Context<AppEnv>): ViewpointId {
  const viewpointId = VIEWPOINT_IDS.find((id) => id === c.req.param('viewpointId'));
  if (viewpointId === undefined) {
    throw new AppError('NOT_FOUND', '観点が見つかりません。');
  }
  return viewpointId;
}

/** 操作者（ログイン中の利用者）の閲覧範囲。管理者は全設備、一般は割り当てたハウスと配下の設備。 */
export function scopeOfRequest(
  c: Context<AppEnv>,
  deps: Pick<ApiDeps, 'facilityScope'>,
): Promise<EquipmentScope> {
  // 同じリクエストの中だけ使い回す（認証は、リクエストごとに新しい利用者のオブジェクトを返す）。
  // リクエストをまたいでは使い回さないため、割り当て・権限の変更は、次のリクエストから反映される
  const user = c.get('user');
  const cached = SCOPE_OF_REQUEST.get(user);
  if (cached !== undefined) {
    return cached;
  }
  const scope = deps.facilityScope.scopeOf(user);
  SCOPE_OF_REQUEST.set(user, scope);
  return scope;
}

const SCOPE_OF_REQUEST = new WeakMap<object, Promise<EquipmentScope>>();

/**
 * 設備の指定がなければ、閲覧できる最初のハウスを対象にする（ヘッダーで選択中の設備がない場合）。
 * 閲覧範囲外の設備の指定は、存在しないもの（NOT_FOUND）として扱う（設備の有無を、漏らさない）。
 */
export async function resolveEquipmentId(
  deps: Pick<ApiDeps, 'equipmentService'>,
  requested: EquipmentId | undefined,
  scope: EquipmentScope,
): Promise<EquipmentId> {
  if (requested !== undefined) {
    if (!canViewEquipment(scope, requested)) {
      throw new AppError('NOT_FOUND', EQUIPMENT_NOT_FOUND_MESSAGE);
    }
    return requested;
  }
  const firstFacility = filterEquipmentTree(scope, await deps.equipmentService.getTree())
    .facilities[0];
  if (firstFacility === undefined) {
    throw new AppError(
      'NOT_FOUND',
      scope.kind === 'all' ? '設備が登録されていません。' : '閲覧できる設備がありません。',
    );
  }
  return firstFacility.facility.equipmentId;
}
